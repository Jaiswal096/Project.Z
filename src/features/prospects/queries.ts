import type {
  AccountDossier,
  BuyingWindow,
  PaginatedProspects,
  Vertical,
  WindowStatus
} from '@/lib/db/types';

export interface ProspectsFeedResponse extends PaginatedProspects {
  totalPages: number;
  stats?: Record<Vertical, { companies: number; openWindows: number; signals: number }>;
}

export interface WindowTimelineMetrics {
  totalDays: number;
  elapsedDays: number;
  daysRemaining: number;
  progressPct: number;
  isUrgent: boolean;
}

export interface AccountDossierResponse extends AccountDossier {
  primaryWindow: BuyingWindow | null;
  timeline: WindowTimelineMetrics | null;
  citedSignalCount: number;
}

export interface SignalLiftMetric {
  signal_type: string;
  deals_with_signal: number;
  won_with_signal: number;
  win_rate: number;
  lift_vs_baseline: number;
  avg_deal_value: number;
  model_weight: number | null;
}

export interface MatchedDealExample {
  company_name: string;
  matched_canonical: string;
  outcome: 'won' | 'lost';
  close_date: string;
  deal_value: number;
  pre_close_signals: Array<{
    id: string;
    signal_type: string;
    event_date: string;
    title: string;
    lead_days: number;
  }>;
}

export interface BacktestResult {
  total_deals: number;
  matched_deals: number;
  unmatched_deals: number;
  baseline_win_rate: number;
  signal_present_win_rate: number;
  no_signal_win_rate: number;
  conversion_lift: number;
  historical_precision: number;
  signal_recall: number;
  total_won_pipeline: number;
  signal_attributed_pipeline: number;
  lead_window_days: [number, number];
  signal_breakdown: SignalLiftMetric[];
  matched_examples: MatchedDealExample[];
}

export interface BacktestApiResponse {
  mode: 'sample' | 'upload';
  result: BacktestResult;
}

export interface ProspectsFilterState {
  vertical: Vertical | 'all';
  status: WindowStatus | 'all';
  minConfidence: number;
  search: string;
  page: number;
  pageSize: number;
}

export async function fetchProspectsFeed(
  filters: ProspectsFilterState,
  signal?: AbortSignal
): Promise<ProspectsFeedResponse> {
  const qs = new URLSearchParams();
  if (filters.vertical !== 'all') qs.set('vertical', filters.vertical);
  if (filters.status !== 'all') qs.set('status', filters.status);
  if (filters.minConfidence > 0) qs.set('minConfidence', String(filters.minConfidence));
  if (filters.search.trim()) qs.set('search', filters.search.trim());
  qs.set('page', String(filters.page));
  qs.set('pageSize', String(filters.pageSize));
  qs.set('includeStats', 'true');

  const resp = await fetch(`/api/prospects?${qs.toString()}`, {
    method: 'GET',
    signal,
    cache: 'no-store'
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error ?? 'Failed to fetch prospects feed.');
  }
  return data as ProspectsFeedResponse;
}

export async function runSampleBacktest(params: {
  minLeadDays: number;
  maxLeadDays: number;
}): Promise<BacktestApiResponse> {
  const resp = await fetch('/api/backtest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      useSample: true,
      minLeadDays: params.minLeadDays,
      maxLeadDays: params.maxLeadDays
    })
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error ?? 'Sample backtest failed.');
  }
  return data as BacktestApiResponse;
}

export async function uploadBacktestCsv(params: {
  file: File;
  minLeadDays: number;
  maxLeadDays: number;
}): Promise<BacktestApiResponse> {
  const form = new FormData();
  form.append('file', params.file);
  form.append('minLeadDays', String(params.minLeadDays));
  form.append('maxLeadDays', String(params.maxLeadDays));

  const resp = await fetch('/api/backtest', {
    method: 'POST',
    body: form
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error ?? 'CSV backtest failed.');
  }
  return data as BacktestApiResponse;
}
