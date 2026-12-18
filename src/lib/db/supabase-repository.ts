import crypto from 'node:crypto';
import { getSupabaseAdmin } from './supabase-admin';
import { extractWarningMetadata } from './warning-metadata';
import type {
  AccountDossier,
  BuyingWindow,
  Company,
  CompanyAlias,
  IcpMatchQuery,
  PaginatedProspects,
  ProspectListItem,
  ProspectQueryParams,
  ReasoningTrace,
  RevenueIntelRepository,
  SignalEvent,
  Vertical,
  WindowStatus
} from './types';
import type {
  WatcherEvaluationResult,
  WatcherMatchItem,
  WatcherRepository,
  WatcherRuleRecord,
  WatcherRuleSpec
} from './watchers';
import type {
  ContactKind,
  ContactRepository,
  DecisionMakerInput,
  DecisionMakerRecord,
  EmailStatus,
  RoleBucket
} from './contacts';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/db/supabase-repository.ts is strictly server-only.');
}

function safeJsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function mapCompany(rawRow: unknown): Company {
  const row = rawRow as Record<string, unknown>;
  return {
    id: String(row.id),
    canonicalName: String(row.canonical_name),
    normalizedName: String(row.normalized_name),
    domain: (row.domain as string | null) ?? null,
    vertical: row.vertical as Vertical,
    hqCity: (row.hq_city as string | null) ?? null,
    hqState: (row.hq_state as string | null) ?? null,
    ueiOrEin: (row.uei_or_ein as string | null) ?? null,
    employeeBand: (row.employee_band as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function mapWindow(rawRow: unknown): BuyingWindow {
  const row = rawRow as Record<string, unknown>;
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    status: row.status as WindowStatus,
    windowOpenDate: String(row.window_open_date),
    windowCloseDate: String(row.window_close_date),
    whyNow: String(row.why_now),
    confidenceScore: Number(row.confidence_score),
    citedEventIds: safeJsonArray(row.cited_event_ids),
    decisionMakerRoles: safeJsonArray(row.decision_maker_roles),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function mapSignal(rawRow: unknown): SignalEvent {
  const row = rawRow as Record<string, unknown>;
  const signalType = String(row.signal_type);
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    vertical: row.vertical as Vertical,
    signalType,
    eventDate: String(row.event_date),
    title: String(row.title),
    summary: String(row.summary),
    sourceUrl: String(row.source_url),
    ingestedAt: String(row.ingested_at),
    warningMetadata: extractWarningMetadata(signalType, row.raw_payload)
  };
}

export class SupabaseRevenueIntelRepository implements RevenueIntelRepository {
  private get sb() {
    return getSupabaseAdmin();
  }

  private async attachSignalsToWindows(
    rows: Array<{ company: Company; activeWindow: BuyingWindow }>
  ): Promise<ProspectListItem[]> {
    if (rows.length === 0) return [];
    const companyIds = Array.from(new Set(rows.map((r) => r.company.id)));

    const { data: sigRows, error } = await this.sb
      .from('signal_events')
      .select('id, company_id, signal_type, event_date, title, source_url, raw_payload')
      .in('company_id', companyIds)
      .order('event_date', { ascending: false });

    if (error) throw new Error(`Supabase signal_events query failed: ${error.message}`);

    const byCompany = new Map<string, ProspectListItem['recentSignals']>();

    for (const s of sigRows ?? []) {
      const list = byCompany.get(s.company_id) ?? [];
      const signalType = String(s.signal_type);
      list.push({
        id: String(s.id),
        signalType,
        eventDate: String(s.event_date),
        title: String(s.title),
        sourceUrl: String(s.source_url),
        warningMetadata: extractWarningMetadata(signalType, s.raw_payload)
      });
      byCompany.set(s.company_id, list);
    }

    return rows.map(({ company, activeWindow }) => {
      const allSigs = byCompany.get(company.id) ?? [];
      return {
        company,
        activeWindow,
        signalCount: allSigs.length,
        latestEventDate: allSigs[0]?.eventDate ?? null,
        recentSignals: allSigs.slice(0, 3)
      };
    });
  }

  async listProspects(params: ProspectQueryParams): Promise<PaginatedProspects> {
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
    const search = params.search?.trim().toLowerCase() ?? '';
    const targetVertical: Vertical = params.vertical ?? 'healthcare';

    const selectCols =
      'id, company_id, status, window_open_date, window_close_date, why_now, confidence_score, cited_event_ids, decision_maker_roles, created_at, updated_at, companies!inner(id, canonical_name, normalized_name, domain, vertical, hq_city, hq_state, uei_or_ein, employee_band, created_at, updated_at)';

    // Server-side trigram ILIKE search across all indexed Healthcare rows
    if (search) {
      const safeTerm = search.replace(/[%_*,()\\]/g, ' ').trim();
      const pattern = `%${safeTerm}%`;
      if (safeTerm) {
        const [compMatches, winMatches] = await Promise.all([
          this.sb
            .from('companies')
            .select('id')
            .eq('vertical', targetVertical)
            .or(`canonical_name.ilike.${pattern},domain.ilike.${pattern}`)
            .limit(200),
          this.sb
            .from('buying_windows')
            .select(selectCols)
            .eq('companies.vertical', targetVertical)
            .ilike('why_now', pattern)
            .order('confidence_score', { ascending: false })
            .limit(200)
        ]);

        if (compMatches.error) {
          throw new Error(`Supabase search companies failed: ${compMatches.error.message}`);
        }
        if (winMatches.error) {
          throw new Error(`Supabase search buying_windows failed: ${winMatches.error.message}`);
        }

        const matchedCompanyIds = (compMatches.data ?? []).map((c) => String(c.id));
        const extraByCompany =
          matchedCompanyIds.length > 0
            ? await this.sb
                .from('buying_windows')
                .select(selectCols)
                .eq('companies.vertical', targetVertical)
                .in('company_id', matchedCompanyIds)
                .order('confidence_score', { ascending: false })
                .limit(200)
            : { data: [], error: null };

        if (extraByCompany.error) {
          throw new Error(`Supabase search windows failed: ${extraByCompany.error.message}`);
        }

        const dedupedByWindowId = new Map<string, (typeof winMatches.data)[number]>();
        for (const row of [...(extraByCompany.data ?? []), ...(winMatches.data ?? [])]) {
          dedupedByWindowId.set(String(row.id), row);
        }

        const filtered = Array.from(dedupedByWindowId.values())
          .filter((row) => {
            if (params.status && row.status !== params.status) return false;
            if (
              typeof params.minConfidence === 'number' &&
              Number(row.confidence_score) < params.minConfidence
            ) {
              return false;
            }
            return true;
          })
          .toSorted(
            (a, b) =>
              Number(b.confidence_score) - Number(a.confidence_score) ||
              String(b.updated_at).localeCompare(String(a.updated_at))
          );

        const total = filtered.length;
        const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
        const items = await this.attachSignalsToWindows(
          slice.map((row) => ({ company: mapCompany(row.companies), activeWindow: mapWindow(row) }))
        );
        return { items, total, page, pageSize };
      }
    }

    let query = this.sb
      .from('buying_windows')
      .select(selectCols, { count: 'exact' })
      .eq('companies.vertical', targetVertical)
      .order('confidence_score', { ascending: false })
      .order('updated_at', { ascending: false });

    if (params.status) query = query.eq('status', params.status);
    if (typeof params.minConfidence === 'number') {
      query = query.gte('confidence_score', params.minConfidence);
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    const { data, count, error } = await query.range(from, to);
    if (error) throw new Error(`Supabase listProspects failed: ${error.message}`);

    const items = await this.attachSignalsToWindows(
      (data ?? []).map((row) => ({
        company: mapCompany(row.companies),
        activeWindow: mapWindow(row)
      }))
    );

    return { items, total: count ?? items.length, page, pageSize };
  }

  async getAccountDossier(companyId: string): Promise<AccountDossier | null> {
    const { data: compRow, error: compErr } = await this.sb
      .from('companies')
      .select('*')
      .eq('id', companyId)
      .maybeSingle();

    if (compErr) throw new Error(`Supabase company lookup failed: ${compErr.message}`);
    if (!compRow) return null;

    const [aliasRes, sigRes, winRes] = await Promise.all([
      this.sb
        .from('company_aliases')
        .select('*')
        .eq('company_id', companyId)
        .order('match_confidence', { ascending: false }),
      this.sb
        .from('signal_events')
        .select(
          'id, company_id, vertical, signal_type, event_date, title, summary, source_url, raw_payload, ingested_at'
        )
        .eq('company_id', companyId)
        .order('event_date', { ascending: false }),
      this.sb
        .from('buying_windows')
        .select('*')
        .eq('company_id', companyId)
        .order('confidence_score', { ascending: false })
        .order('updated_at', { ascending: false })
    ]);

    if (aliasRes.error) throw new Error(aliasRes.error.message);
    if (sigRes.error) throw new Error(sigRes.error.message);
    if (winRes.error) throw new Error(winRes.error.message);

    const windows = (winRes.data ?? []).map(mapWindow);
    const windowIds = windows.map((w) => w.id);

    let traces: ReasoningTrace[] = [];
    if (windowIds.length > 0) {
      const { data: traceRows, error: trErr } = await this.sb
        .from('reasoning_traces')
        .select('*')
        .in('buying_window_id', windowIds)
        .order('created_at', { ascending: false });
      if (trErr) throw new Error(trErr.message);

      traces = (traceRows ?? []).map((r) => ({
        id: String(r.id),
        buyingWindowId: String(r.buying_window_id),
        modelVersion: String(r.model_version),
        inputEventIds: safeJsonArray(r.input_event_ids),
        stepByStepLogic: String(r.step_by_step_logic),
        tokenCount: Number(r.token_count ?? 0),
        createdAt: String(r.created_at)
      }));
    }

    const aliases: CompanyAlias[] = (aliasRes.data ?? []).map((r) => ({
      id: String(r.id),
      companyId: String(r.company_id),
      rawName: String(r.raw_name),
      rawAddress: r.raw_address ?? null,
      sourceSystem: String(r.source_system),
      matchConfidence: Number(r.match_confidence),
      createdAt: String(r.created_at)
    }));

    return {
      company: mapCompany(compRow),
      aliases,
      signals: (sigRes.data ?? []).map(mapSignal),
      windows,
      traces
    };
  }

  async matchAccountsForIcp(query: IcpMatchQuery): Promise<ProspectListItem[]> {
    const limit = Math.min(10, Math.max(1, query.limit ?? 3));
    const verticals: Vertical[] = query.verticals.length > 0 ? query.verticals : ['healthcare'];
    const rawKeywords = Array.from(
      new Set(query.keywords.map((k) => k.toLowerCase().trim()).filter((k) => k.length >= 3))
    );

    const STOP_TOKENS = new Set([
      'fda',
      'medical',
      'device',
      'devices',
      'trial',
      'trials',
      'regulatory',
      'compliance',
      'platform',
      'systems',
      'solutions',
      'management',
      'safety',
      'monitoring',
      'clinical',
      'patient',
      'submissions',
      'submission',
      'and',
      'for',
      'with',
      'data',
      'analytics',
      'software',
      'services',
      'phase'
    ]);

    const searchTokens = Array.from(
      new Set(
        rawKeywords
          .flatMap((kw) => kw.split(/[\s,/]+/))
          .map((t) =>
            t
              .replace(/510\(?k\)?/gi, '510')
              .replace(/[%_*,()\\"]/g, '')
              .trim()
          )
          .filter((t) => t.length >= 3 && !STOP_TOKENS.has(t))
      )
    ).slice(0, 4);

    const selectCols =
      'id, company_id, status, window_open_date, window_close_date, why_now, confidence_score, cited_event_ids, decision_maker_roles, created_at, updated_at, companies!inner(id, canonical_name, normalized_name, domain, vertical, hq_city, hq_state, uei_or_ein, employee_band, created_at, updated_at)';

    const topPromise = this.sb
      .from('buying_windows')
      .select(selectCols)
      .in('status', ['open', 'closing'])
      .in('companies.vertical', verticals)
      .order('confidence_score', { ascending: false })
      .order('id', { ascending: true })
      .limit(40);

    const kwPromise =
      searchTokens.length > 0
        ? this.sb
            .from('buying_windows')
            .select(selectCols)
            .in('status', ['open', 'closing'])
            .in('companies.vertical', verticals)
            .or(searchTokens.map((t) => `why_now.ilike.%${t}%`).join(','))
            .order('confidence_score', { ascending: false })
            .order('id', { ascending: true })
            .limit(36)
        : Promise.resolve({ data: [], error: null });

    const [topRes, kwRes] = await Promise.all([topPromise, kwPromise]);
    if (topRes.error)
      throw new Error(`Supabase matchAccountsForIcp failed: ${topRes.error.message}`);

    const kwCorpus = rawKeywords.join(' ');
    const wantsClinical = /\b(clinical|trial|phase|eclinical|cro|rwe|recruitment|biopharma)\b/.test(
      kwCorpus
    );
    const wantsDevices =
      /\b(510\(k\)|510k|pma|surgical|implant|cardiac|device|medtech|de novo)\b/.test(kwCorpus);
    const wantsQuality = /\b(recall|qms|capa|cgmp|gxp|quality|enforcement|inspection)\b/.test(
      kwCorpus
    );

    const seenCompanyIds = new Set<string>();
    const pool: Array<{ company: Company; activeWindow: BuyingWindow; preScore: number }> = [];

    for (const res of [kwRes, topRes]) {
      for (const row of res.data ?? []) {
        const company = mapCompany(row.companies);
        if (seenCompanyIds.has(company.id)) continue;
        seenCompanyIds.add(company.id);
        const activeWindow = mapWindow(row);
        const text = `${company.canonicalName} ${activeWindow.whyNow}`.toLowerCase();
        const hits = searchTokens.reduce((acc, tok) => acc + (text.includes(tok) ? 1 : 0), 0);
        pool.push({
          company,
          activeWindow,
          preScore: activeWindow.confidenceScore + hits * 0.14
        });
      }
    }

    const topCandidates = pool
      .toSorted((a, b) => b.preScore - a.preScore || a.company.id.localeCompare(b.company.id))
      .slice(0, Math.max(limit * 3, 9));

    const hydrated = await this.attachSignalsToWindows(
      topCandidates.map(({ company, activeWindow }) => ({ company, activeWindow }))
    );

    return hydrated
      .map((item) => {
        const sigTypes = new Set(item.recentSignals.map((s) => s.signalType));
        const hay = `${item.company.canonicalName} ${item.activeWindow.whyNow} ${item.recentSignals
          .map(
            (s) =>
              `${s.signalType} ${s.title} ${(s.warningMetadata?.cfrCitations ?? []).join(' ')} ${(s.warningMetadata?.deficiencyCategories ?? []).join(' ')}`
          )
          .join(' ')}`.toLowerCase();
        const hits = searchTokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
        let intentBonus = 0;
        if (
          wantsClinical &&
          (sigTypes.has('clinical_trial_phase2') || sigTypes.has('clinical_trial_phase3'))
        ) {
          intentBonus += 0.09;
        }
        if (
          wantsDevices &&
          (sigTypes.has('fda_510k_clearance') ||
            sigTypes.has('fda_pma_approval') ||
            sigTypes.has('fda_de_novo_grant'))
        ) {
          intentBonus += 0.09;
        }
        if (
          wantsQuality &&
          (sigTypes.has('fda_warning_letter') ||
            sigTypes.has('fda_recall_displacement') ||
            sigTypes.has('fda_cgmp_enforcement_displacement'))
        ) {
          intentBonus += sigTypes.has('fda_warning_letter') ? 0.11 : 0.09;
        }
        return { score: item.activeWindow.confidenceScore + hits * 0.14 + intentBonus, item };
      })
      .toSorted((a, b) => b.score - a.score || a.item.company.id.localeCompare(b.item.company.id))
      .slice(0, limit)
      .map((x) => x.item);
  }

  async getVerticalStats(): Promise<
    Record<Vertical, { companies: number; openWindows: number; signals: number }>
  > {
    const verticals: Vertical[] = ['healthcare', 'tech_infra', 'public_infra'];
    const entries = await Promise.all(
      verticals.map(async (v) => {
        const [cRes, wRes, sRes] = await Promise.all([
          this.sb.from('companies').select('id', { count: 'exact', head: true }).eq('vertical', v),
          this.sb
            .from('buying_windows')
            .select('id, companies!inner(vertical)', { count: 'exact', head: true })
            .eq('status', 'open')
            .eq('companies.vertical', v),
          this.sb
            .from('signal_events')
            .select('id', { count: 'exact', head: true })
            .eq('vertical', v)
        ]);
        if (cRes.error) throw new Error(cRes.error.message);
        if (wRes.error) throw new Error(wRes.error.message);
        if (sRes.error) throw new Error(sRes.error.message);
        return [
          v,
          {
            companies: cRes.count ?? 0,
            openWindows: wRes.count ?? 0,
            signals: sRes.count ?? 0
          }
        ] as const;
      })
    );

    return Object.fromEntries(entries) as Record<
      Vertical,
      { companies: number; openWindows: number; signals: number }
    >;
  }
}

export class SupabaseWatcherRepository implements WatcherRepository {
  private get sb() {
    return getSupabaseAdmin();
  }

  private mapRule(rawRow: unknown): WatcherRuleRecord {
    const row = rawRow as Record<string, unknown>;
    return {
      id: String(row.id),
      workspaceId: String(row.workspace_id ?? 'ws_demo_sandbox'),
      name: String(row.name),
      naturalLanguagePrompt: String(row.natural_language_prompt),
      compiledSpec: JSON.parse(String(row.compiled_spec_json)) as WatcherRuleSpec,
      deliveryChannel: (row.delivery_channel as 'none' | 'slack' | 'webhook') ?? 'none',
      deliveryTarget: (row.delivery_target as string | null) ?? null,
      isActive: Boolean(row.is_active),
      matchCount: Number(row.match_count ?? 0),
      lastEvaluatedAt: (row.last_evaluated_at as string | null) ?? null,
      lastNotifiedAt: (row.last_notified_at as string | null) ?? null,
      createdAt: String(row.created_at)
    };
  }

  async listRules(workspaceId = 'ws_demo_sandbox'): Promise<WatcherRuleRecord[]> {
    const { data, error } = await this.sb
      .from('watcher_rules')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('is_active', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => this.mapRule(r));
  }

  async getRule(id: string, workspaceId = 'ws_demo_sandbox'): Promise<WatcherRuleRecord | null> {
    const { data, error } = await this.sb
      .from('watcher_rules')
      .select('*')
      .eq('id', id)
      .eq('workspace_id', workspaceId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapRule(data) : null;
  }

  async evaluateRuleSpec(spec: WatcherRuleSpec, limit = 25): Promise<WatcherEvaluationResult> {
    const t0 = Date.now();
    const verticals: Vertical[] = spec.verticals.length > 0 ? spec.verticals : ['healthcare'];
    const statuses: WindowStatus[] = spec.statuses.length > 0 ? spec.statuses : ['open', 'closing'];
    const allowedStatesList = spec.states.map((s) => s.trim().toUpperCase()).filter(Boolean);

    let winQuery = this.sb
      .from('buying_windows')
      .select('*, companies!inner(*)')
      .in('companies.vertical', verticals)
      .in('status', statuses)
      .gte('confidence_score', spec.minConfidence)
      .order('confidence_score', { ascending: false })
      .limit(300);

    if (allowedStatesList.length > 0) {
      winQuery = winQuery.in('companies.hq_state', allowedStatesList);
    }

    const { data, error } = await winQuery;

    if (error) throw new Error(error.message);
    const rows = data ?? [];
    if (rows.length === 0) {
      return {
        totalMatches: 0,
        evaluatedAt: new Date().toISOString(),
        latencyMs: Date.now() - t0,
        matches: []
      };
    }

    const companyIds = Array.from(new Set(rows.map((r) => String(r.company_id))));
    const { data: sigRows, error: sigErr } = await this.sb
      .from('signal_events')
      .select('id, company_id, signal_type, event_date, title, summary, source_url, raw_payload')
      .in('company_id', companyIds)
      .order('event_date', { ascending: false });
    if (sigErr) throw new Error(sigErr.message);

    const sigMap = new Map<string, typeof sigRows>();
    for (const s of sigRows ?? []) {
      const arr = sigMap.get(s.company_id) ?? [];
      arr.push(s);
      sigMap.set(s.company_id, arr);
    }

    const allowedStates = new Set(spec.states.map((s) => s.trim().toUpperCase()).filter(Boolean));
    const allowedTypes = new Set(
      spec.signalTypes.map((s) => s.trim().toLowerCase()).filter(Boolean)
    );
    const keywords = spec.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
    const nowMs = Date.now();
    const matched: WatcherMatchItem[] = [];

    for (const row of rows) {
      const company = mapCompany(row.companies);
      const activeWindow = mapWindow(row);
      const reasons: string[] = [];

      if (allowedStates.size > 0) {
        const st = (company.hqState ?? '').trim().toUpperCase();
        if (!st || !allowedStates.has(st)) continue;
        reasons.push(`HQ/Performance state: ${st}`);
      }

      const sigs = sigMap.get(company.id) ?? [];
      if (sigs.length < Math.max(1, spec.minSignalCount)) continue;
      if (spec.minSignalCount > 1) reasons.push(`${sigs.length} corroborated signals`);

      const latestDate = sigs[0]?.event_date ?? null;
      if (latestDate && spec.maxDaysSinceLatestSignal > 0) {
        const ageDays = Math.max(
          0,
          Math.floor((nowMs - Date.parse(`${latestDate.slice(0, 10)}T00:00:00Z`)) / 86_400_000)
        );
        if (ageDays > spec.maxDaysSinceLatestSignal) continue;
        reasons.push(`Latest trigger ${ageDays}d ago`);
      }

      if (allowedTypes.size > 0) {
        const hits = Array.from(
          new Set(sigs.map((s) => s.signal_type).filter((t) => allowedTypes.has(t.toLowerCase())))
        );
        if (hits.length === 0) continue;
        reasons.push(`Signal match: ${hits.join(', ')}`);
      }

      if (keywords.length > 0) {
        const hay = [
          company.canonicalName,
          company.domain ?? '',
          activeWindow.whyNow,
          ...sigs.map((s) => `${s.title} ${s.summary}`)
        ]
          .join(' ')
          .toLowerCase();
        const hits = keywords.filter((kw) => hay.includes(kw));
        if (hits.length === 0) continue;
        reasons.push(`Keyword match: ${hits.slice(0, 3).join(', ')}`);
      }

      reasons.push(`Confidence ${Math.round(activeWindow.confidenceScore * 100)}%`);
      matched.push({
        company,
        activeWindow,
        signalCount: sigs.length,
        latestEventDate: latestDate,
        recentSignals: sigs.slice(0, 3).map((s) => {
          const sigType = String(s.signal_type);
          return {
            id: String(s.id),
            signalType: sigType,
            eventDate: String(s.event_date),
            title: String(s.title),
            sourceUrl: String(s.source_url),
            warningMetadata: extractWarningMetadata(sigType, s.raw_payload)
          };
        }),
        matchReasons: reasons
      });
    }

    return {
      totalMatches: matched.length,
      evaluatedAt: new Date().toISOString(),
      latencyMs: Date.now() - t0,
      matches: matched.slice(0, Math.max(1, Math.min(50, limit)))
    };
  }

  async createRule(input: {
    workspaceId?: string;
    name: string;
    naturalLanguagePrompt: string;
    compiledSpec: WatcherRuleSpec;
    deliveryChannel?: 'none' | 'slack' | 'webhook';
    deliveryTarget?: string | null;
  }): Promise<{ rule: WatcherRuleRecord; evaluation: WatcherEvaluationResult }> {
    const id = `wch_${crypto.randomBytes(8).toString('hex')}`;
    const workspaceId = input.workspaceId ?? 'ws_demo_sandbox';
    const evaluation = await this.evaluateRuleSpec(input.compiledSpec, 25);

    const { error } = await this.sb.from('watcher_rules').insert({
      id,
      workspace_id: workspaceId,
      name: input.name.trim(),
      natural_language_prompt: input.naturalLanguagePrompt.trim(),
      compiled_spec_json: JSON.stringify(input.compiledSpec),
      delivery_channel: input.deliveryChannel ?? 'none',
      delivery_target: input.deliveryTarget?.trim() || null,
      is_active: 1,
      match_count: evaluation.totalMatches,
      last_evaluated_at: evaluation.evaluatedAt
    });
    if (error) throw new Error(error.message);

    const rule = await this.getRule(id, workspaceId);
    if (!rule) throw new Error(`Failed to reload newly created watcher '${id}'.`);
    return { rule, evaluation };
  }

  async toggleRule(
    id: string,
    isActive: boolean,
    workspaceId = 'ws_demo_sandbox'
  ): Promise<WatcherRuleRecord | null> {
    const { error } = await this.sb
      .from('watcher_rules')
      .update({ is_active: isActive ? 1 : 0 })
      .eq('id', id)
      .eq('workspace_id', workspaceId);
    if (error) throw new Error(error.message);
    return this.getRule(id, workspaceId);
  }

  async deleteRule(id: string, workspaceId = 'ws_demo_sandbox'): Promise<boolean> {
    const { data, error } = await this.sb
      .from('watcher_rules')
      .delete()
      .eq('id', id)
      .eq('workspace_id', workspaceId)
      .select('id');
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  async refreshRuleMatchCount(
    id: string,
    workspaceId = 'ws_demo_sandbox'
  ): Promise<{ rule: WatcherRuleRecord; evaluation: WatcherEvaluationResult } | null> {
    const existing = await this.getRule(id, workspaceId);
    if (!existing) return null;
    const evaluation = await this.evaluateRuleSpec(existing.compiledSpec, 25);

    const { error } = await this.sb
      .from('watcher_rules')
      .update({ match_count: evaluation.totalMatches, last_evaluated_at: evaluation.evaluatedAt })
      .eq('id', id)
      .eq('workspace_id', workspaceId);
    if (error) throw new Error(error.message);

    const updated = await this.getRule(id, workspaceId);
    if (!updated) return null;
    return { rule: updated, evaluation };
  }
}

export class SupabaseContactRepository implements ContactRepository {
  private get sb() {
    return getSupabaseAdmin();
  }

  async listByCompany(companyId: string): Promise<DecisionMakerRecord[]> {
    const { data, error } = await this.sb
      .from('decision_makers')
      .select('*')
      .eq('company_id', companyId)
      .order('contact_kind', { ascending: true })
      .order('confidence_score', { ascending: false })
      .order('enriched_at', { ascending: false });
    if (error) throw new Error(error.message);

    return (data ?? []).map((r) => ({
      id: String(r.id),
      companyId: String(r.company_id),
      contactKind: r.contact_kind as ContactKind,
      fullName: r.full_name ?? null,
      jobTitle: String(r.job_title),
      roleBucket: r.role_bucket as RoleBucket,
      workEmail: r.work_email ?? null,
      emailStatus: r.email_status as EmailStatus,
      phone: r.phone ?? null,
      linkedinUrl: r.linkedin_url ?? null,
      sourceProvider: r.source_provider as DecisionMakerRecord['sourceProvider'],
      mxProvider: r.mx_provider ?? null,
      confidenceScore: Number(r.confidence_score),
      enrichedAt: String(r.enriched_at)
    }));
  }

  async replaceCompanyContacts(
    companyId: string,
    contacts: DecisionMakerInput[]
  ): Promise<DecisionMakerRecord[]> {
    const nowIso = new Date().toISOString();
    const { error: delErr } = await this.sb
      .from('decision_makers')
      .delete()
      .eq('company_id', companyId);
    if (delErr) throw new Error(delErr.message);

    const seenKeys = new Set<string>();
    const payload: Array<Record<string, unknown>> = [];
    for (const item of contacts) {
      const dedupeKey = `${item.contactKind}:${(item.workEmail ?? '').toLowerCase()}:${(item.fullName ?? '').toLowerCase()}:${item.jobTitle.toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      payload.push({
        id: `ct_${crypto.randomBytes(8).toString('hex')}`,
        company_id: companyId,
        contact_kind: item.contactKind,
        full_name: item.fullName?.trim() || null,
        job_title: item.jobTitle.trim(),
        role_bucket: item.roleBucket,
        work_email: item.workEmail?.trim().toLowerCase() || null,
        email_status: item.emailStatus,
        phone: item.phone?.trim() || null,
        linkedin_url: item.linkedinUrl?.trim() || null,
        source_provider: item.sourceProvider,
        mx_provider: item.mxProvider?.trim() || null,
        confidence_score: Math.min(1, Math.max(0, Number(item.confidenceScore.toFixed(2)))),
        enriched_at: nowIso
      });
    }

    if (payload.length > 0) {
      const { error: insErr } = await this.sb.from('decision_makers').insert(payload);
      if (insErr) throw new Error(insErr.message);
    }

    return this.listByCompany(companyId);
  }
}
