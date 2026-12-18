import { NextRequest, NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/repository';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import type { WindowStatus } from '@/lib/db/types';
import { getActiveWorkspaceContext } from '@/lib/supabase/server';
import { extractPrimarySignalIdentifier, getPublicAppBaseUrl } from '@/lib/watchers-notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_EXPORT_ROWS = 500;

const CSV_HEADERS = [
  'company_name',
  'domain',
  'hq_city',
  'hq_state',
  'latest_signal_type',
  'latest_signal_date',
  'cfr_or_nct_id',
  'confidence_score',
  'window_close_date',
  'decision_maker_roles',
  'why_now',
  'source_url',
  'dossier_url'
] as const;

interface ExportRow {
  company_name: string;
  domain: string;
  hq_city: string;
  hq_state: string;
  latest_signal_type: string;
  latest_signal_date: string;
  cfr_or_nct_id: string;
  confidence_score: string;
  window_close_date: string;
  decision_maker_roles: string;
  why_now: string;
  source_url: string;
  dossier_url: string;
}

function escapeCsvCell(raw: unknown): string {
  let str = String(raw ?? '').replace(/\r\n|\r|\n/g, ' ');
  // Guard spreadsheet formula injection cleanly while keeping numbers intact
  if (/^[=+@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function serializeCsv(rows: ExportRow[]): string {
  const lines = [CSV_HEADERS.join(',')];
  for (const row of rows) {
    lines.push(CSV_HEADERS.map((col) => escapeCsvCell(row[col])).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

function parseRoles(raw: unknown): string {
  if (Array.isArray(raw)) return raw.map(String).join('; ');
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(String).join('; ');
    } catch {
      return raw;
    }
  }
  return '';
}

async function querySupabaseExportRows(params: {
  q: string;
  signalType: string;
  minConfidence: number | null;
  status: WindowStatus | null;
  companyId: string | null;
}): Promise<ExportRow[]> {
  const sb = getSupabaseAdmin();
  const baseUrl = getPublicAppBaseUrl();
  const selectCols =
    'id, company_id, status, window_close_date, why_now, confidence_score, decision_maker_roles, updated_at, companies!inner(id, canonical_name, domain, vertical, hq_city, hq_state)';

  // When signalType is specified without companyId, filter matching company IDs first so
  // high-signal non-top-500 accounts (e.g., all 120 FDA Warning Letters) are never omitted.
  let signalFilteredCompanyIds: string[] | null = null;
  if (params.signalType && !params.companyId) {
    const { data: matchSigs, error: matchSigErr } = await sb
      .from('signal_events')
      .select('company_id')
      .eq('vertical', 'healthcare')
      .eq('signal_type', params.signalType)
      .order('event_date', { ascending: false })
      .limit(1500);
    if (matchSigErr) throw new Error(matchSigErr.message);
    signalFilteredCompanyIds = Array.from(
      new Set((matchSigs ?? []).map((r) => String(r.company_id)))
    );
    if (signalFilteredCompanyIds.length === 0) return [];
  }

  let query = sb
    .from('buying_windows')
    .select(selectCols)
    .eq('companies.vertical', 'healthcare')
    .order('confidence_score', { ascending: false })
    .order('updated_at', { ascending: false })
    .limit(MAX_EXPORT_ROWS);

  if (params.companyId) {
    query = query.eq('company_id', params.companyId);
  } else {
    if (params.status) query = query.eq('status', params.status);
    if (typeof params.minConfidence === 'number') {
      query = query.gte('confidence_score', params.minConfidence);
    }
    if (signalFilteredCompanyIds) {
      query = query.in('company_id', signalFilteredCompanyIds.slice(0, 500));
    }
  }

  // If q looks for company name cleanly via PostgREST, include dedicated company lookup alongside window query
  let winRows: Array<Record<string, unknown>> = [];
  if (params.q && !params.companyId) {
    const safeTerm = params.q.replace(/[%_*,()\\]/g, ' ').trim();
    const pattern = `%${safeTerm}%`;
    const [compRes, winRes] = await Promise.all([
      sb
        .from('companies')
        .select('id')
        .eq('vertical', 'healthcare')
        .or(`canonical_name.ilike.${pattern},domain.ilike.${pattern}`)
        .limit(300),
      sb
        .from('buying_windows')
        .select(selectCols)
        .eq('companies.vertical', 'healthcare')
        .ilike('why_now', pattern)
        .order('confidence_score', { ascending: false })
        .limit(MAX_EXPORT_ROWS)
    ]);
    if (compRes.error) throw new Error(compRes.error.message);
    if (winRes.error) throw new Error(winRes.error.message);

    const allowedSet = signalFilteredCompanyIds ? new Set(signalFilteredCompanyIds) : null;
    const cIds = (compRes.data ?? []).map((r) => String(r.id));
    const byCompRes =
      cIds.length > 0
        ? await sb
            .from('buying_windows')
            .select(selectCols)
            .eq('companies.vertical', 'healthcare')
            .in('company_id', cIds)
            .order('confidence_score', { ascending: false })
            .limit(MAX_EXPORT_ROWS)
        : { data: [], error: null };
    if (byCompRes.error) throw new Error(byCompRes.error.message);

    const dedup = new Map<string, Record<string, unknown>>();
    for (const r of [...(byCompRes.data ?? []), ...(winRes.data ?? [])]) {
      const rec = r as Record<string, unknown>;
      if (allowedSet && !allowedSet.has(String(rec.company_id))) continue;
      if (params.status && rec.status !== params.status) continue;
      if (
        typeof params.minConfidence === 'number' &&
        Number(rec.confidence_score) < params.minConfidence
      ) {
        continue;
      }
      dedup.set(String(rec.id), rec);
    }
    winRows = Array.from(dedup.values())
      .toSorted((a, b) => Number(b.confidence_score) - Number(a.confidence_score))
      .slice(0, MAX_EXPORT_ROWS);
  } else {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    winRows = (data ?? []) as Array<Record<string, unknown>>;
  }

  if (winRows.length === 0) return [];

  const companyIds = Array.from(new Set(winRows.map((w) => String(w.company_id))));
  // Fetch in small chunks with explicit range so Supabase's 1000-row cap never drops signals
  const signalsByCompany = new Map<string, Array<Record<string, unknown>>>();
  const batchChunks: string[][] = [];
  for (let i = 0; i < companyIds.length; i += 40) {
    batchChunks.push(companyIds.slice(i, i + 40));
  }

  await Promise.all(
    batchChunks.map(async (batchIds) => {
      let sigQuery = sb
        .from('signal_events')
        .select('id, company_id, signal_type, event_date, source_url, raw_payload')
        .in('company_id', batchIds)
        .order('event_date', { ascending: false })
        .limit(1000);

      if (params.signalType) {
        sigQuery = sigQuery.eq('signal_type', params.signalType);
      }

      const { data: sigRows, error: sigErr } = await sigQuery;
      if (sigErr) throw new Error(sigErr.message);

      for (const s of (sigRows ?? []) as Array<Record<string, unknown>>) {
        const cid = String(s.company_id);
        const arr = signalsByCompany.get(cid) ?? [];
        arr.push(s);
        signalsByCompany.set(cid, arr);
      }
    })
  );

  const out: ExportRow[] = [];
  for (const w of winRows) {
    const compRaw = Array.isArray(w.companies) ? w.companies[0] : w.companies;
    const comp = (compRaw ?? {}) as Record<string, unknown>;
    const cid = String(comp.id ?? w.company_id);
    const sigs = signalsByCompany.get(cid) ?? [];
    if (params.signalType && sigs.length === 0) continue;

    const latest = sigs[0];
    const sigType = latest ? String(latest.signal_type) : '';
    const sigDate = latest ? String(latest.event_date) : '';
    const srcUrl = latest ? String(latest.source_url) : '';
    const identifier = latest
      ? extractPrimarySignalIdentifier(sigType, latest.raw_payload, srcUrl)
      : '';

    out.push({
      company_name: String(comp.canonical_name ?? ''),
      domain: comp.domain ? String(comp.domain) : '',
      hq_city: comp.hq_city ? String(comp.hq_city) : '',
      hq_state: comp.hq_state ? String(comp.hq_state) : '',
      latest_signal_type: sigType,
      latest_signal_date: sigDate,
      cfr_or_nct_id: identifier,
      confidence_score: Number(w.confidence_score ?? 0).toFixed(2),
      window_close_date: String(w.window_close_date ?? ''),
      decision_maker_roles: parseRoles(w.decision_maker_roles),
      why_now: String(w.why_now ?? ''),
      source_url: srcUrl,
      dossier_url: `${baseUrl}/dashboard/prospects/${encodeURIComponent(cid)}`
    });

    if (out.length >= MAX_EXPORT_ROWS) break;
  }

  return out;
}

async function querySqliteExportRows(params: {
  q: string;
  signalType: string;
  minConfidence: number | null;
  status: WindowStatus | null;
  companyId: string | null;
}): Promise<ExportRow[]> {
  const repo = getRepository();
  const baseUrl = getPublicAppBaseUrl();

  if (params.companyId) {
    const dossier = await repo.getAccountDossier(params.companyId);
    if (!dossier) return [];
    const latest = params.signalType
      ? dossier.signals.find((s) => s.signalType === params.signalType)
      : dossier.signals[0];
    const win = dossier.windows[0];
    if (!win) return [];
    const identifier = latest
      ? (latest.warningMetadata?.cfrCitations?.[0] ??
        extractPrimarySignalIdentifier(latest.signalType, null, latest.sourceUrl))
      : '';

    return [
      {
        company_name: dossier.company.canonicalName,
        domain: dossier.company.domain ?? '',
        hq_city: dossier.company.hqCity ?? '',
        hq_state: dossier.company.hqState ?? '',
        latest_signal_type: latest?.signalType ?? '',
        latest_signal_date: latest?.eventDate ?? '',
        cfr_or_nct_id: identifier,
        confidence_score: win.confidenceScore.toFixed(2),
        window_close_date: win.windowCloseDate,
        decision_maker_roles: win.decisionMakerRoles.join('; '),
        why_now: win.whyNow,
        source_url: latest?.sourceUrl ?? '',
        dossier_url: `${baseUrl}/dashboard/prospects/${encodeURIComponent(dossier.company.id)}`
      }
    ];
  }

  const allItems = [];
  for (let p = 1; p <= 5; p += 1) {
    const res = await repo.listProspects({
      vertical: 'healthcare',
      status: params.status ?? undefined,
      minConfidence: params.minConfidence ?? undefined,
      search: params.q || undefined,
      page: p,
      pageSize: 100
    });
    allItems.push(...res.items);
    if (allItems.length >= res.total || res.items.length < 100) break;
  }

  return allItems
    .filter(
      (item) =>
        !params.signalType || item.recentSignals.some((s) => s.signalType === params.signalType)
    )
    .slice(0, MAX_EXPORT_ROWS)
    .map((item) => {
      const latest = params.signalType
        ? (item.recentSignals.find((s) => s.signalType === params.signalType) ??
          item.recentSignals[0])
        : item.recentSignals[0];
      const identifier = latest
        ? (latest.warningMetadata?.cfrCitations?.[0] ??
          extractPrimarySignalIdentifier(latest.signalType, null, latest.sourceUrl))
        : '';
      return {
        company_name: item.company.canonicalName,
        domain: item.company.domain ?? '',
        hq_city: item.company.hqCity ?? '',
        hq_state: item.company.hqState ?? '',
        latest_signal_type: latest?.signalType ?? '',
        latest_signal_date: latest?.eventDate ?? '',
        cfr_or_nct_id: identifier,
        confidence_score: item.activeWindow.confidenceScore.toFixed(2),
        window_close_date: item.activeWindow.windowCloseDate,
        decision_maker_roles: item.activeWindow.decisionMakerRoles.join('; '),
        why_now: item.activeWindow.whyNow,
        source_url: latest?.sourceUrl ?? '',
        dossier_url: `${baseUrl}/dashboard/prospects/${encodeURIComponent(item.company.id)}`
      };
    });
}

export async function GET(request: NextRequest) {
  try {
    const ctx = await getActiveWorkspaceContext();
    if (!ctx) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const sp = request.nextUrl.searchParams;
    const q = (sp.get('q') ?? sp.get('search') ?? '').trim();
    const signalType = (sp.get('signalType') ?? '').trim();
    const companyId = sp.get('companyId')?.trim() || null;

    const rawMinConf = sp.get('minConfidence');
    const parsedConf = rawMinConf ? Number.parseFloat(rawMinConf) : Number.NaN;
    const minConfidence =
      Number.isFinite(parsedConf) && parsedConf >= 0 && parsedConf <= 1 ? parsedConf : null;

    const rawStatus = sp.get('status');
    const status: WindowStatus | null =
      rawStatus === 'open' || rawStatus === 'closing' || rawStatus === 'closed' ? rawStatus : null;

    const backend = (process.env.DB_BACKEND ?? 'sqlite').trim().toLowerCase();
    const rows =
      backend === 'supabase'
        ? await querySupabaseExportRows({ q, signalType, minConfidence, status, companyId })
        : await querySqliteExportRows({ q, signalType, minConfidence, status, companyId });

    const todayStr = new Date().toISOString().slice(0, 10);
    const filename = `signalledger-healthcare-windows-${todayStr}.csv`;

    return new NextResponse(serializeCsv(rows), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store'
      }
    });
  } catch (error) {
    console.error('[GET /api/prospects/export] Error:', error);
    return NextResponse.json(
      { error: 'Failed to export Healthcare buying windows.' },
      { status: 500 }
    );
  }
}
