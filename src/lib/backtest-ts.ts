import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  BacktestResult,
  MatchedDealExample,
  SignalLiftMetric
} from '@/features/prospects/queries';
import { getSupabaseAdmin } from './db/supabase-admin';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/backtest-ts.ts is strictly server-only.');
}

interface ParsedDealRow {
  companyName: string;
  outcome: 'won' | 'lost';
  closeDate: string;
  dealValue: number;
}

interface CompanyIndexItem {
  id: string;
  canonicalName: string;
  normKey: string;
  tokens: Set<string>;
}

interface SignalRow {
  id: string;
  companyId: string;
  signalType: string;
  eventDate: string;
  title: string;
}

const LEGAL_SUFFIXES = new Set([
  'inc',
  'incorporated',
  'corp',
  'corporation',
  'llc',
  'ltd',
  'limited',
  'co',
  'company',
  'plc',
  'gmbh',
  'sa',
  'nv',
  'ag',
  'holdings',
  'group',
  'partners',
  'international',
  'intl'
]);

const MS_PER_DAY = 86_400_000;

function normalizeName(raw: string): { normKey: string; tokens: Set<string> } {
  const cleaned = raw
    .toLowerCase()
    .replaceAll(/&/g, ' and ')
    .replaceAll(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && !LEGAL_SUFFIXES.has(tok));
  return {
    normKey: cleaned.join(' '),
    tokens: new Set(cleaned)
  };
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function normalizeOutcome(raw: string | undefined): 'won' | 'lost' | null {
  if (!raw) return null;
  const val = raw.trim().toLowerCase();
  if (
    val === 'won' ||
    val === 'closed_won' ||
    val === 'closed won' ||
    val === '1' ||
    val === 'true' ||
    val === 'win'
  ) {
    return 'won';
  }
  if (
    val === 'lost' ||
    val === 'closed_lost' ||
    val === 'closed lost' ||
    val === '0' ||
    val === 'false' ||
    val === 'loss'
  ) {
    return 'lost';
  }
  return null;
}

function parseDealValue(raw: string | undefined): number {
  if (!raw) return 0;
  const parsed = Number.parseFloat(raw.replaceAll(/[$,]/g, '').trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function parseDealsFromCsvText(csvText: string): ParsedDealRow[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
  const colIdx = (names: string[]): number => headers.findIndex((h) => names.includes(h));

  const nameIdx = colIdx(['company_name', 'account_name', 'company']);
  const outcomeIdx = colIdx(['outcome', 'stage', 'status']);
  const closeIdx = colIdx(['close_date', 'closed_at']);
  const valueIdx = colIdx(['deal_value', 'amount']);

  if (nameIdx < 0 || outcomeIdx < 0 || closeIdx < 0) return [];

  const deals: ParsedDealRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const row = parseCsvLine(lines[i]);
    const companyName = (row[nameIdx] ?? '').trim();
    const outcome = normalizeOutcome(row[outcomeIdx]);
    const closeDate = (row[closeIdx] ?? '').trim().slice(0, 10);
    if (!companyName || !outcome || !/^\d{4}-\d{2}-\d{2}$/.test(closeDate)) continue;

    deals.push({
      companyName,
      outcome,
      closeDate,
      dealValue: valueIdx >= 0 ? parseDealValue(row[valueIdx]) : 0
    });
  }
  return deals;
}

function matchCompany(rawName: string, index: CompanyIndexItem[]): CompanyIndexItem | null {
  const probe = normalizeName(rawName);
  if (!probe.normKey) return null;

  for (const item of index) {
    if (item.normKey === probe.normKey) return item;
  }

  let best: CompanyIndexItem | null = null;
  let bestScore = 0;

  for (const item of index) {
    if (item.tokens.size === 0 || probe.tokens.size === 0) continue;
    let intersection = 0;
    for (const tok of probe.tokens) {
      if (item.tokens.has(tok)) intersection += 1;
    }
    if (intersection === 0) continue;

    const union = probe.tokens.size + item.tokens.size - intersection;
    const jaccard = intersection / union;
    const containment = intersection / Math.min(probe.tokens.size, item.tokens.size);
    const score = jaccard * 0.65 + containment * 0.35;

    if (score >= 0.72 && score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  return best;
}

async function loadBacktestDatasetFromSupabase(useSample: boolean): Promise<{
  companies: CompanyIndexItem[];
  signalsByCompany: Map<string, SignalRow[]>;
  sampleDeals: ParsedDealRow[];
}> {
  const sb = getSupabaseAdmin();

  const [compResp, sigResp, dealsResp] = await Promise.all([
    sb.from('companies').select('id,canonical_name').range(0, 1999),
    sb.from('signal_events').select('id,company_id,signal_type,event_date,title').range(0, 4999),
    useSample
      ? sb.from('crm_deals').select('company_name,outcome,close_date,deal_value').range(0, 999)
      : Promise.resolve({ data: [], error: null })
  ]);

  if (compResp.error) throw new Error(`Supabase companies read failed: ${compResp.error.message}`);
  if (sigResp.error)
    throw new Error(`Supabase signal_events read failed: ${sigResp.error.message}`);

  const companies: CompanyIndexItem[] = (compResp.data ?? []).map((row) => {
    const canonicalName = String(row.canonical_name);
    const norm = normalizeName(canonicalName);
    return {
      id: String(row.id),
      canonicalName,
      normKey: norm.normKey,
      tokens: norm.tokens
    };
  });

  const signalsByCompany = new Map<string, SignalRow[]>();
  for (const row of sigResp.data ?? []) {
    const companyId = String(row.company_id);
    const list = signalsByCompany.get(companyId) ?? [];
    list.push({
      id: String(row.id),
      companyId,
      signalType: String(row.signal_type),
      eventDate: String(row.event_date).slice(0, 10),
      title: String(row.title)
    });
    signalsByCompany.set(companyId, list);
  }

  const sampleDeals: ParsedDealRow[] = [];
  if (useSample && !dealsResp.error && Array.isArray(dealsResp.data)) {
    for (const row of dealsResp.data) {
      const outcome = normalizeOutcome(String(row.outcome ?? ''));
      const closeDate = String(row.close_date ?? '').slice(0, 10);
      if (!outcome || !/^\d{4}-\d{2}-\d{2}$/.test(closeDate)) continue;
      sampleDeals.push({
        companyName: String(row.company_name),
        outcome,
        closeDate,
        dealValue: Number(row.deal_value ?? 0) || 0
      });
    }
  }

  return { companies, signalsByCompany, sampleDeals };
}

export async function runTsBacktestFallback(options: {
  useSample: boolean;
  csvText?: string;
  minLeadDays: number;
  maxLeadDays: number;
}): Promise<BacktestResult> {
  const { companies, signalsByCompany, sampleDeals } = await loadBacktestDatasetFromSupabase(
    options.useSample
  );

  let deals: ParsedDealRow[] = [];
  if (options.useSample) {
    if (sampleDeals.length > 0) {
      deals = sampleDeals;
    } else {
      const samplePath = path.join(process.cwd(), 'data', 'sample_crm_deals.csv');
      const fileText = await readFile(samplePath, 'utf8');
      deals = parseDealsFromCsvText(fileText);
    }
  } else {
    deals = parseDealsFromCsvText(options.csvText ?? '');
  }

  if (deals.length === 0) {
    throw new Error(
      'No valid CRM rows found. Required columns: company_name, outcome, close_date.'
    );
  }

  let matchedCount = 0;
  const allSignalTypes = new Set<string>();
  const evaluated = deals.map((deal) => {
    const matched = matchCompany(deal.companyName, companies);
    const closeMs = Date.parse(`${deal.closeDate}T00:00:00Z`);
    const preCloseSignals: Array<SignalRow & { leadDays: number }> = [];

    if (matched) {
      matchedCount += 1;
      for (const sig of signalsByCompany.get(matched.id) ?? []) {
        const eventMs = Date.parse(`${sig.eventDate}T00:00:00Z`);
        if (!Number.isFinite(eventMs) || !Number.isFinite(closeMs)) continue;
        const leadDays = Math.round((closeMs - eventMs) / MS_PER_DAY);
        if (leadDays >= options.minLeadDays && leadDays <= options.maxLeadDays) {
          preCloseSignals.push({ ...sig, leadDays });
          allSignalTypes.add(sig.signalType);
        }
      }
      preCloseSignals.sort((a, b) => a.leadDays - b.leadDays);
    }

    return {
      ...deal,
      matched,
      preCloseSignals,
      hasSignal: preCloseSignals.length > 0
    };
  });

  const total = evaluated.length;
  const totalWon = evaluated.filter((r) => r.outcome === 'won').length;
  const baselineWinRate = total > 0 ? totalWon / total : 0;

  const withSig = evaluated.filter((r) => r.hasSignal);
  const noSig = evaluated.filter((r) => !r.hasSignal);
  const wonWithSig = withSig.filter((r) => r.outcome === 'won').length;
  const wonNoSig = noSig.filter((r) => r.outcome === 'won').length;

  const signalPresentWinRate = withSig.length > 0 ? wonWithSig / withSig.length : 0;
  const noSignalWinRate = noSig.length > 0 ? wonNoSig / noSig.length : 0;
  const conversionLift = baselineWinRate > 0 ? signalPresentWinRate / baselineWinRate : 0;
  const signalRecall = totalWon > 0 ? wonWithSig / totalWon : 0;

  const totalWonPipeline = evaluated
    .filter((r) => r.outcome === 'won')
    .reduce((sum, r) => sum + r.dealValue, 0);
  const signalAttributedPipeline = withSig
    .filter((r) => r.outcome === 'won')
    .reduce((sum, r) => sum + r.dealValue, 0);

  const signalBreakdown: SignalLiftMetric[] = Array.from(allSignalTypes)
    .map((signalType) => {
      const subset = evaluated.filter((r) =>
        r.preCloseSignals.some((sig) => sig.signalType === signalType)
      );
      const subWon = subset.filter((r) => r.outcome === 'won').length;
      const subWinRate = subset.length > 0 ? subWon / subset.length : 0;
      const avgVal =
        subset.length > 0 ? subset.reduce((sum, r) => sum + r.dealValue, 0) / subset.length : 0;
      return {
        signal_type: signalType,
        deals_with_signal: subset.length,
        won_with_signal: subWon,
        win_rate: Number(subWinRate.toFixed(4)),
        lift_vs_baseline:
          baselineWinRate > 0 ? Number((subWinRate / baselineWinRate).toFixed(2)) : 0,
        avg_deal_value: Number(avgVal.toFixed(2)),
        model_weight: null
      };
    })
    .toSorted(
      (a, b) => b.lift_vs_baseline - a.lift_vs_baseline || b.deals_with_signal - a.deals_with_signal
    );

  const matchedExamples: MatchedDealExample[] = evaluated
    .filter((r) => r.matched && r.hasSignal)
    .slice(0, 12)
    .map((r) => ({
      company_name: r.companyName,
      matched_canonical: r.matched!.canonicalName,
      outcome: r.outcome,
      close_date: r.closeDate,
      deal_value: r.dealValue,
      pre_close_signals: r.preCloseSignals.slice(0, 3).map((s) => ({
        id: s.id,
        signal_type: s.signalType,
        event_date: s.eventDate,
        title: s.title,
        lead_days: s.leadDays
      }))
    }));

  return {
    total_deals: total,
    matched_deals: matchedCount,
    unmatched_deals: total - matchedCount,
    baseline_win_rate: Number(baselineWinRate.toFixed(4)),
    signal_present_win_rate: Number(signalPresentWinRate.toFixed(4)),
    no_signal_win_rate: Number(noSignalWinRate.toFixed(4)),
    conversion_lift: Number(conversionLift.toFixed(2)),
    historical_precision: Number(signalPresentWinRate.toFixed(4)),
    signal_recall: Number(signalRecall.toFixed(4)),
    total_won_pipeline: Math.round(totalWonPipeline),
    signal_attributed_pipeline: Math.round(signalAttributedPipeline),
    lead_window_days: [options.minLeadDays, options.maxLeadDays],
    signal_breakdown: signalBreakdown,
    matched_examples: matchedExamples
  };
}
