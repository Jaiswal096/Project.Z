import path from 'node:path';
import type {
  BacktestResult,
  MatchedDealExample,
  SignalLiftMetric
} from '@/features/prospects/queries';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/backtest/ts-engine.ts is strictly server-only.');
}

interface CompanyLite {
  id: string;
  canonicalName: string;
  normalizedName: string;
}

interface SignalLite {
  id: string;
  companyId: string;
  signalType: string;
  eventDate: string;
  title: string;
}

interface ParsedDeal {
  companyName: string;
  outcome: 'won' | 'lost';
  closeDateMs: number;
  closeDateIso: string;
  dealValue: number;
}

const MS_PER_DAY = 86_400_000;

const LEGAL_SUFFIXES = [
  'incorporated',
  'corporation',
  'limited',
  'company',
  'pllc',
  'corp',
  'inc',
  'llc',
  'llp',
  'ltd',
  'plc',
  'co'
];

const COLD_SAMPLE_ACCOUNTS = [
  'Northbridge Industrial Packaging LLC',
  'Redwood Regional Staffing Group',
  'Clearview Commercial Interiors Inc.',
  'Harborline Wholesale Foods Corp.',
  'Summit Valley Property Management',
  'Ironwood Precision Tooling Co.',
  'Oakridge Logistics & Warehousing',
  'Bluewater Marine Fabrication LLC',
  'Silverline Regional Distribution',
  'Crestview Office Equipment Supply',
  'Midwest Grain & Milling Partners',
  'Cascade Commercial Roofing Inc.',
  'Granite Peak Aggregates LLC',
  'Riverbend Printing & Signage Co.',
  'Lakeshore Commercial HVAC Services',
  'Mapleleaf Wholesale Textiles Inc.',
  'Sunbelt Packaging Solutions LLC',
  'Prairie Wind Agricultural Supply',
  'Bridgeport Mechanical Contractors',
  'Evergreen Fleet Leasing Corp.',
  'Keystone Material Handling Inc.',
  'TriCounty Waste & Recycling LLC',
  'Heartland Cold Freight Lines',
  'Bayside Marine Terminal Services',
  'Cornerstone Janitorial Systems',
  'Cedar Rapids Millwork & Cabinetry',
  'Pinecrest Paper & Corrugated Co.',
  'Valley Forge Fasteners Corp.',
  'Metroline Courier & Parcel LLC',
  'Oakmont Commercial Landscaping',
  'Starlight Apparel Distributors',
  'Westside Auto Parts Wholesale',
  'Highland Beverage Bottling Co.',
  'Crossroads Tire & Fleet Service',
  'Beacon Hill Office Furnishings',
  'Clearwater Pool & Spa Supply'
];

function canonicalizeName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replaceAll(/['\u2019]/g, '')
    .replaceAll('&', ' and ')
    .replaceAll(/[^a-z0-9\s]/g, ' ')
    .trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  while (tokens.length > 1 && LEGAL_SUFFIXES.includes(tokens[tokens.length - 1])) {
    tokens.pop();
  }
  return tokens.join(' ');
}

function tokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const setA = new Set(a.split(' '));
  const setB = new Set(b.split(' '));
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) overlap += 1;
  }
  return (2 * overlap) / (setA.size + setB.size);
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function normalizeOutcome(raw: string | undefined): 'won' | 'lost' | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (['won', 'closed_won', 'closed won', '1', 'true', 'win'].includes(v)) return 'won';
  if (['lost', 'closed_lost', 'closed lost', '0', 'false', 'loss'].includes(v)) return 'lost';
  return null;
}

function parseDealValue(raw: string | undefined): number {
  if (!raw) return 0;
  const num = Number.parseFloat(raw.replaceAll(/[$,\s]/g, ''));
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function parseCsvDeals(csvText: string): ParsedDeal[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
  const idxName = headers.findIndex((h) => ['company_name', 'account_name', 'company'].includes(h));
  const idxOutcome = headers.findIndex((h) => ['outcome', 'stage', 'status'].includes(h));
  const idxDate = headers.findIndex((h) => ['close_date', 'closed_at'].includes(h));
  const idxVal = headers.findIndex((h) => ['deal_value', 'amount'].includes(h));

  if (idxName < 0 || idxOutcome < 0 || idxDate < 0) {
    throw new Error(
      'CSV must include headers: company_name, outcome, close_date (and optional deal_value).'
    );
  }

  const deals: ParsedDeal[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const companyName = cols[idxName]?.trim() ?? '';
    const outcome = normalizeOutcome(cols[idxOutcome]);
    const closeDateIso = (cols[idxDate] ?? '').trim().slice(0, 10);
    const closeDateMs = Date.parse(`${closeDateIso}T00:00:00Z`);

    if (!companyName || !outcome || closeDateIso.length !== 10 || !Number.isFinite(closeDateMs)) {
      continue;
    }

    deals.push({
      companyName,
      outcome,
      closeDateIso,
      closeDateMs,
      dealValue: idxVal >= 0 ? parseDealValue(cols[idxVal]) : 0
    });
  }

  return deals;
}

/**
 * Deterministic PRNG (Mulberry32) so 60-deal sample backtests are reproducible across reloads.
 */
function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d_2b_79_f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const HISTORICAL_SAMPLE_MIN_MS = Date.parse('2025-06-01T00:00:00Z');
const HISTORICAL_SAMPLE_MAX_MS = Date.parse('2026-11-30T00:00:00Z');

function buildGroundedSampleDeals(
  companies: CompanyLite[],
  signalsByCompany: Map<string, SignalLite[]>
): ParsedDeal[] {
  const rng = seededRng(42);
  const eligible: Array<{
    comp: CompanyLite;
    minAllowedMs: number;
    maxAllowedMs: number;
  }> = [];

  for (const comp of companies.toSorted((a, b) => a.canonicalName.localeCompare(b.canonicalName))) {
    for (const sig of signalsByCompany.get(comp.id) ?? []) {
      const evMs = Date.parse(`${sig.eventDate.slice(0, 10)}T00:00:00Z`);
      if (!Number.isFinite(evMs)) continue;
      const minAllowedMs = Math.max(HISTORICAL_SAMPLE_MIN_MS, evMs + 20 * MS_PER_DAY);
      const maxAllowedMs = Math.min(HISTORICAL_SAMPLE_MAX_MS, evMs + 110 * MS_PER_DAY);
      if (minAllowedMs <= maxAllowedMs) {
        eligible.push({ comp, minAllowedMs, maxAllowedMs });
        break;
      }
    }
  }

  // Deterministic Fisher-Yates shuffle on eligible historical accounts
  for (let i = eligible.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
  }

  const chosenSignal = eligible.slice(0, Math.min(24, eligible.length));
  const valuesHigh = [45_000, 65_000, 85_000, 120_000, 175_000];
  const valuesCold = [25_000, 35_000, 50_000, 75_000];
  const deals: ParsedDeal[] = [];

  chosenSignal.forEach(({ comp, minAllowedMs, maxAllowedMs }, idx) => {
    const spanDays = Math.max(0, Math.floor((maxAllowedMs - minAllowedMs) / MS_PER_DAY));
    const closeMs = minAllowedMs + Math.floor(rng() * (spanDays + 1)) * MS_PER_DAY;
    const closeIso = new Date(closeMs).toISOString().slice(0, 10);
    const won = idx < Math.floor(chosenSignal.length * 0.72);

    deals.push({
      companyName: comp.canonicalName,
      outcome: won ? 'won' : 'lost',
      closeDateMs: closeMs,
      closeDateIso: closeIso,
      dealValue: valuesHigh[Math.floor(rng() * valuesHigh.length)]
    });
  });

  const coldCount = Math.max(12, 60 - deals.length);
  const coldSpanDays = Math.floor(
    (HISTORICAL_SAMPLE_MAX_MS - HISTORICAL_SAMPLE_MIN_MS) / MS_PER_DAY
  );
  for (let i = 0; i < coldCount; i += 1) {
    const offsetDays = Math.floor(rng() * (coldSpanDays + 1));
    const closeMs = HISTORICAL_SAMPLE_MIN_MS + offsetDays * MS_PER_DAY;
    const closeIso = new Date(closeMs).toISOString().slice(0, 10);
    const won = i < Math.max(2, Math.floor(coldCount * 0.14));

    deals.push({
      companyName: COLD_SAMPLE_ACCOUNTS[i % COLD_SAMPLE_ACCOUNTS.length],
      outcome: won ? 'won' : 'lost',
      closeDateMs: closeMs,
      closeDateIso: closeIso,
      dealValue: valuesCold[Math.floor(rng() * valuesCold.length)]
    });
  }

  return deals;
}

/**
 * Lightweight L2-regularized Logistic Regression (batch gradient descent) in pure TypeScript.
 * Matches scikit-learn LogisticRegression(C=1.0) directional feature weights without Python.
 */
function fitL2LogisticWeights(X: number[][], y: number[]): number[] {
  const n = X.length;
  const d = X[0]?.length ?? 0;
  if (n < 10 || d === 0) return [];

  const weights = Array.from<number>({ length: d }).fill(0);
  let bias = 0;
  const lr = 0.25;
  const l2 = 1.0 / n; // Equivalent to C=1.0 inverse regularization strength

  for (let iter = 0; iter < 400; iter += 1) {
    const gradW = Array.from<number>({ length: d }).fill(0);
    let gradB = 0;

    for (let i = 0; i < n; i += 1) {
      let z = bias;
      const row = X[i];
      for (let j = 0; j < d; j += 1) {
        z += row[j] * weights[j];
      }
      const clampedZ = Math.max(-30, Math.min(30, z));
      const pred = 1 / (1 + Math.exp(-clampedZ));
      const err = pred - y[i];
      gradB += err;
      for (let j = 0; j < d; j += 1) {
        if (row[j] !== 0) gradW[j] += err * row[j];
      }
    }

    bias -= (lr * gradB) / n;
    for (let j = 0; j < d; j += 1) {
      weights[j] -= lr * (gradW[j] / n + l2 * weights[j]);
    }
  }

  return weights.map((w) => Number(w.toFixed(3)));
}

async function loadGraphSnapshot(): Promise<{
  companies: CompanyLite[];
  signalsByCompany: Map<string, SignalLite[]>;
}> {
  const backend = (process.env.DB_BACKEND ?? 'sqlite').trim().toLowerCase();

  if (backend === 'supabase') {
    const sb = getSupabaseAdmin();
    const [compRes, sigRes] = await Promise.all([
      sb.from('companies').select('id, canonical_name, normalized_name').limit(2000),
      sb
        .from('signal_events')
        .select('id, company_id, signal_type, event_date, title')
        .order('event_date', { ascending: false })
        .limit(5000)
    ]);

    if (compRes.error) throw new Error(`Supabase companies load failed: ${compRes.error.message}`);
    if (sigRes.error)
      throw new Error(`Supabase signal_events load failed: ${sigRes.error.message}`);

    const companies: CompanyLite[] = (compRes.data ?? []).map((r) => ({
      id: String(r.id),
      canonicalName: String(r.canonical_name),
      normalizedName: canonicalizeName(String(r.canonical_name))
    }));

    const signalsByCompany = new Map<string, SignalLite[]>();
    for (const s of sigRes.data ?? []) {
      const cid = String(s.company_id);
      const list = signalsByCompany.get(cid) ?? [];
      list.push({
        id: String(s.id),
        companyId: cid,
        signalType: String(s.signal_type),
        eventDate: String(s.event_date),
        title: String(s.title)
      });
      signalsByCompany.set(cid, list);
    }

    return { companies, signalsByCompany };
  }

  // Local SQLite fallback (dynamically imported so Vercel never fails bundling native bindings)
  const { default: Database } = await import('better-sqlite3');
  const dbPath = path.resolve(
    /*turbopackIgnore: true*/ process.cwd(),
    process.env.SQLITE_DB_PATH ?? './data/local.db'
  );
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });

  try {
    const compRows = db
      .prepare('SELECT id, canonical_name, normalized_name FROM companies LIMIT 2000')
      .all() as Array<{ id: string; canonical_name: string; normalized_name: string }>;

    const sigRows = db
      .prepare(
        'SELECT id, company_id, signal_type, event_date, title FROM signal_events ORDER BY event_date DESC LIMIT 5000'
      )
      .all() as Array<{
      id: string;
      company_id: string;
      signal_type: string;
      event_date: string;
      title: string;
    }>;

    const companies: CompanyLite[] = compRows.map((r) => ({
      id: r.id,
      canonicalName: r.canonical_name,
      normalizedName: canonicalizeName(r.canonical_name)
    }));

    const signalsByCompany = new Map<string, SignalLite[]>();
    for (const s of sigRows) {
      const list = signalsByCompany.get(s.company_id) ?? [];
      list.push({
        id: s.id,
        companyId: s.company_id,
        signalType: s.signal_type,
        eventDate: s.event_date,
        title: s.title
      });
      signalsByCompany.set(s.company_id, list);
    }

    return { companies, signalsByCompany };
  } finally {
    db.close();
  }
}

export async function runTsBacktest(options: {
  useSample: boolean;
  csvText?: string;
  minLeadDays: number;
  maxLeadDays: number;
}): Promise<BacktestResult> {
  const { companies, signalsByCompany } = await loadGraphSnapshot();

  const deals = options.useSample
    ? buildGroundedSampleDeals(companies, signalsByCompany)
    : parseCsvDeals(options.csvText ?? '');

  if (deals.length === 0) {
    throw new Error(
      'No valid CRM deals found. Required columns: company_name, outcome, close_date.'
    );
  }

  // Build exact + first-token blocking index for fast entity lookup
  const exactIndex = new Map<string, CompanyLite>();
  const tokenBlocks = new Map<string, CompanyLite[]>();
  for (const c of companies) {
    exactIndex.set(c.normalizedName, c);
    const firstTok = c.normalizedName.split(' ')[0];
    if (firstTok) {
      const arr = tokenBlocks.get(firstTok) ?? [];
      arr.push(c);
      tokenBlocks.set(firstTok, arr);
    }
  }

  let matchedDeals = 0;
  const allSignalTypes = new Set<string>();

  const evaluated = deals.map((deal) => {
    const norm = canonicalizeName(deal.companyName);
    let matched: CompanyLite | null = exactIndex.get(norm) ?? null;

    if (!matched) {
      const firstTok = norm.split(' ')[0];
      const candidates = firstTok ? (tokenBlocks.get(firstTok) ?? []) : [];
      let bestScore = 0;
      for (const cand of candidates) {
        const score = tokenSimilarity(norm, cand.normalizedName);
        if (score >= 0.85 && score > bestScore) {
          bestScore = score;
          matched = cand;
        }
      }
    }

    const preCloseSignals: Array<SignalLite & { leadDays: number }> = [];
    if (matched) {
      matchedDeals += 1;
      for (const sig of signalsByCompany.get(matched.id) ?? []) {
        const evMs = Date.parse(`${sig.eventDate.slice(0, 10)}T00:00:00Z`);
        if (!Number.isFinite(evMs)) continue;
        const leadDays = Math.round((deal.closeDateMs - evMs) / MS_PER_DAY);
        if (leadDays >= options.minLeadDays && leadDays <= options.maxLeadDays) {
          preCloseSignals.push({ ...sig, leadDays });
          allSignalTypes.add(sig.signalType);
        }
      }
    }

    return {
      ...deal,
      matched,
      preCloseSignals,
      hasSignal: preCloseSignals.length > 0
    };
  });

  const total = evaluated.length;
  const totalWon = evaluated.filter((e) => e.outcome === 'won').length;
  const baselineWinRate = total > 0 ? totalWon / total : 0;

  const withSig = evaluated.filter((e) => e.hasSignal);
  const noSig = evaluated.filter((e) => !e.hasSignal);
  const wonWithSig = withSig.filter((e) => e.outcome === 'won').length;
  const wonNoSig = noSig.filter((e) => e.outcome === 'won').length;

  const sigWinRate = withSig.length > 0 ? wonWithSig / withSig.length : 0;
  const noSigWinRate = noSig.length > 0 ? wonNoSig / noSig.length : 0;
  const lift = baselineWinRate > 0 ? sigWinRate / baselineWinRate : 0;
  const recall = totalWon > 0 ? wonWithSig / totalWon : 0;

  const totalWonPipeline = evaluated
    .filter((e) => e.outcome === 'won')
    .reduce((sum, e) => sum + e.dealValue, 0);
  const signalAttributedPipeline = withSig
    .filter((e) => e.outcome === 'won')
    .reduce((sum, e) => sum + e.dealValue, 0);

  const sortedTypes = Array.from(allSignalTypes).toSorted();
  const y = evaluated.map((e) => (e.outcome === 'won' ? 1 : 0));
  const hasBothClasses = new Set(y).size === 2;
  const modelWeightsMap = new Map<string, number>();

  if (sortedTypes.length > 0 && hasBothClasses && evaluated.length >= 10) {
    const X = evaluated.map((row) => {
      const present = new Set(row.preCloseSignals.map((s) => s.signalType));
      return sortedTypes.map((st) => (present.has(st) ? 1 : 0));
    });
    const fitted = fitL2LogisticWeights(X, y);
    sortedTypes.forEach((st, idx) => {
      if (typeof fitted[idx] === 'number') modelWeightsMap.set(st, fitted[idx]);
    });
  }

  const signalBreakdown: SignalLiftMetric[] = sortedTypes
    .map((st) => {
      const subset = evaluated.filter((r) => r.preCloseSignals.some((s) => s.signalType === st));
      const subWon = subset.filter((r) => r.outcome === 'won').length;
      const wr = subset.length > 0 ? subWon / subset.length : 0;
      const avgVal =
        subset.length > 0 ? subset.reduce((s, r) => s + r.dealValue, 0) / subset.length : 0;

      return {
        signal_type: st,
        deals_with_signal: subset.length,
        won_with_signal: subWon,
        win_rate: Number(wr.toFixed(4)),
        lift_vs_baseline: baselineWinRate > 0 ? Number((wr / baselineWinRate).toFixed(2)) : 0,
        avg_deal_value: Number(avgVal.toFixed(2)),
        model_weight: modelWeightsMap.has(st) ? modelWeightsMap.get(st)! : null
      };
    })
    .toSorted(
      (a, b) => b.lift_vs_baseline - a.lift_vs_baseline || b.deals_with_signal - a.deals_with_signal
    );

  const matchedExamples: MatchedDealExample[] = withSig.slice(0, 10).map((r) => ({
    company_name: r.companyName,
    matched_canonical: r.matched?.canonicalName ?? r.companyName,
    outcome: r.outcome,
    close_date: r.closeDateIso,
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
    matched_deals: matchedDeals,
    unmatched_deals: total - matchedDeals,
    baseline_win_rate: Number(baselineWinRate.toFixed(4)),
    signal_present_win_rate: Number(sigWinRate.toFixed(4)),
    no_signal_win_rate: Number(noSigWinRate.toFixed(4)),
    conversion_lift: Number(lift.toFixed(2)),
    historical_precision: Number(sigWinRate.toFixed(4)),
    signal_recall: Number(recall.toFixed(4)),
    total_won_pipeline: Number(totalWonPipeline.toFixed(2)),
    signal_attributed_pipeline: Number(signalAttributedPipeline.toFixed(2)),
    lead_window_days: [options.minLeadDays, options.maxLeadDays],
    signal_breakdown: signalBreakdown,
    matched_examples: matchedExamples
  };
}
