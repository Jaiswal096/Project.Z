'use client';

import { ChangeEvent, useState } from 'react';
import { toast } from 'sonner';
import { WorkspaceNav } from '@/components/workspace-nav';
import {
  Bar,
  BarChart,
  type BarShapeProps,
  CartesianGrid,
  Rectangle,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { formatShortMonospaceDate, formatSignalLabel } from '@/features/audit/types';
import {
  type BacktestApiResponse,
  runSampleBacktest,
  uploadBacktestCsv
} from '@/features/prospects/queries';

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  }).format(value);
}

function renderBacktestBarShape(barProps: BarShapeProps) {
  return (
    <Rectangle
      x={barProps.x}
      y={barProps.y}
      width={barProps.width}
      height={barProps.height}
      radius={[6, 6, 0, 0]}
      fill={(barProps.payload as { fill?: string } | undefined)?.fill ?? 'var(--primary)'}
    />
  );
}

export function BacktestDashboard() {
  const [minLeadDays, setMinLeadDays] = useState(15);
  const [maxLeadDays, setMaxLeadDays] = useState(180);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<BacktestApiResponse | null>(null);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [isSampleRun, setIsSampleRun] = useState(false);

  async function handleRunSample() {
    setLoading(true);
    setError(null);
    setUploadedName(null);
    setIsSampleRun(true);
    try {
      const data = await runSampleBacktest({ minLeadDays, maxLeadDays });
      setResponse(data);
      toast.success(
        `Sample backtest complete · ${data.result.conversion_lift.toFixed(2)}x calibrated lift`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sample backtest failed.';
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setError(null);
    setUploadedName(file.name);
    setIsSampleRun(false);
    try {
      const data = await uploadBacktestCsv({ file, minLeadDays, maxLeadDays });
      setResponse(data);
      toast.success(
        `Evaluated ${file.name} · ${data.result.conversion_lift.toFixed(2)}x signal lift`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to evaluate CSV.';
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  }

  const res = response?.result ?? null;
  const useSample = response?.mode === 'sample' || (isSampleRun && response?.mode !== 'upload');
  const baselinePct = res ? Number((res.baseline_win_rate * 100).toFixed(1)) : 0;
  const chartData =
    res?.signal_breakdown.map((row) => {
      const winRatePct = Number((row.win_rate * 100).toFixed(1));
      return {
        name: formatSignalLabel(row.signal_type),
        signalType: row.signal_type,
        winRatePct,
        fill: winRatePct >= baselinePct ? 'var(--primary)' : 'var(--border)',
        lift: row.lift_vs_baseline,
        deals: row.deals_with_signal,
        won: row.won_with_signal
      };
    }) ?? [];

  return (
    <div data-surface='editorial-light' className='bg-background text-foreground min-h-screen'>
      <WorkspaceNav
        rightSlot={
          <span className='text-muted-foreground font-mono text-[11px]'>
            Zero-leakage pre-close temporal join
          </span>
        }
      />

      <main className='mx-auto max-w-7xl px-4 py-8 sm:px-6'>
        {/* Header + Controls */}
        <section className='glass-panel rounded-2xl p-6'>
          <div className='flex flex-col justify-between gap-5 lg:flex-row lg:items-end'>
            <div className='max-w-2xl'>
              <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
                Quantitative Validation Engine
              </p>
              <h1 className='text-foreground mt-1 text-2xl font-semibold tracking-tight'>
                CRM Historical Lift Backtester
              </h1>
              <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
                Upload Closed-Won and Closed-Lost deals to prove calibrated conversion lift before
                launching a single sequence. Every join enforces strict pre-close timing (signals
                must occur {minLeadDays}–{maxLeadDays} days before close date).
              </p>
            </div>

            <div className='flex flex-wrap items-center gap-2.5'>
              <label className='border-border bg-background text-foreground hover:border-foreground/40 inline-flex h-10 cursor-pointer items-center rounded-xl border px-4 font-mono text-xs font-medium transition-colors'>
                <input
                  type='file'
                  accept='.csv,text/csv'
                  disabled={loading}
                  onChange={handleFileChange}
                  className='hidden'
                />
                Upload CRM CSV
              </label>

              <button
                type='button'
                disabled={loading}
                onClick={() => void handleRunSample()}
                className='bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl px-4 font-mono text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60'
              >
                {loading ? 'Evaluating historical lift...' : 'Run 60-Deal Sample Backtest →'}
              </button>
            </div>
          </div>

          {/* Pre-Close Window Sliders */}
          <div className='border-border/70 mt-5 grid gap-4 border-t pt-4 sm:grid-cols-2 lg:max-w-xl'>
            <div>
              <div className='text-muted-foreground flex justify-between font-mono text-[11px]'>
                <span>Min Pre-Close Lead</span>
                <strong className='text-foreground'>{minLeadDays} days</strong>
              </div>
              <input
                type='range'
                min={5}
                max={60}
                step={5}
                value={minLeadDays}
                onChange={(e) => setMinLeadDays(Number(e.target.value))}
                className='accent-primary mt-1.5 w-full'
              />
            </div>

            <div>
              <div className='text-muted-foreground flex justify-between font-mono text-[11px]'>
                <span>Max Pre-Close Lookback</span>
                <strong className='text-foreground'>{maxLeadDays} days</strong>
              </div>
              <input
                type='range'
                min={60}
                max={365}
                step={15}
                value={maxLeadDays}
                onChange={(e) => setMaxLeadDays(Number(e.target.value))}
                className='accent-primary mt-1.5 w-full'
              />
            </div>
          </div>

          {uploadedName && (
            <p className='text-muted-foreground mt-3 font-mono text-xs'>
              Evaluated file: <strong className='text-foreground'>{uploadedName}</strong>
            </p>
          )}
        </section>

        {error && (
          <div className='border-destructive/30 bg-destructive/10 text-destructive mt-4 rounded-xl border px-4 py-3 text-xs'>
            {error}
          </div>
        )}

        {/* Empty State */}
        {!res && !loading && (
          <div className='border-input bg-card mt-6 rounded-2xl border border-dashed p-12 text-center'>
            <p className='text-muted-foreground/75 font-mono text-xs tracking-wider uppercase'>
              Ready To Evaluate
            </p>
            <p className='text-muted-foreground mx-auto mt-2 max-w-md text-sm'>
              Click <strong>Run 60-Deal Sample Backtest</strong> to evaluate a grounded CRM dataset
              against the Live Signal Graph, or upload any CSV with columns{' '}
              <code>company_name, outcome, close_date, deal_value</code>.
            </p>
          </div>
        )}

        {/* Quantitative Results */}
        {res && (
          <div className='mt-6 space-y-6'>
            {useSample && (
              <div
                role='status'
                className='border-signal-warn/40 bg-signal-warn-soft text-signal-warn rounded-xl border px-4 py-3 text-xs leading-relaxed shadow-xs'
              >
                <p className='font-medium'>
                  <strong className='font-mono font-semibold uppercase tracking-wide'>
                    SIMULATED DEMO DATA
                  </strong>{' '}
                  — These metrics are generated from a synthetic sample dataset for product
                  demonstration. Upload your own anonymized Closed-Won / Closed-Lost CSV to measure
                  real historical lift.
                </p>
              </div>
            )}

            {/* 4 Headline KPI Cards */}
            <div className='grid gap-4 sm:grid-cols-2 lg:grid-cols-4'>
              <div className='border-primary bg-primary text-primary-foreground rounded-xl border p-5'>
                <p className='text-primary-foreground/70 font-mono text-[10px] tracking-wider uppercase'>
                  Calibrated Conversion Lift
                </p>
                <p className='mt-1.5 font-mono text-3xl font-semibold tabular-nums'>
                  {res.conversion_lift.toFixed(2)}x
                </p>
                <p className='text-primary-foreground/75 mt-1 text-xs tabular-nums'>
                  vs. {formatPct(res.baseline_win_rate)} overall CRM baseline
                </p>
              </div>

              <div className='glass-card rounded-xl p-5'>
                <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                  Signal-Present Win Rate
                </p>
                <p className='text-signal-active mt-1.5 font-mono text-3xl font-semibold tabular-nums'>
                  {formatPct(res.signal_present_win_rate)}
                </p>
                <p className='text-muted-foreground mt-1 text-xs tabular-nums'>
                  vs. {formatPct(res.no_signal_win_rate)} without signal
                </p>
              </div>

              <div className='glass-card rounded-xl p-5'>
                <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                  Won-Deal Signal Recall
                </p>
                <p className='text-foreground mt-1.5 font-mono text-3xl font-semibold tabular-nums'>
                  {formatPct(res.signal_recall)}
                </p>
                <p className='text-muted-foreground mt-1 text-xs tabular-nums'>
                  {res.matched_deals} / {res.total_deals} deals resolved in graph
                </p>
              </div>

              <div className='glass-card rounded-xl p-5'>
                <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
                  Signal-Attributed Revenue
                </p>
                <p className='text-foreground mt-1.5 font-mono text-2xl font-semibold tabular-nums'>
                  {formatUsd(res.signal_attributed_pipeline)}
                </p>
                <p className='text-muted-foreground mt-1 text-xs tabular-nums'>
                  of {formatUsd(res.total_won_pipeline)} total closed-won
                </p>
              </div>
            </div>

            {/* Recharts Win-Rate by Signal Type vs Baseline */}
            <div className='grid gap-6 lg:grid-cols-12'>
              <section className='glass-card rounded-2xl p-6 lg:col-span-7'>
                <div className='flex items-center justify-between'>
                  <div>
                    <h2 className='text-foreground text-base font-semibold tracking-tight'>
                      Historical Win Rate by Signal Type
                    </h2>
                    <p className='text-muted-foreground mt-0.5 text-xs'>
                      Dashed line marks CRM baseline ({baselinePct}%).
                    </p>
                  </div>
                  <span className='text-muted-foreground font-mono text-[11px]'>
                    Window: {res.lead_window_days[0]}–{res.lead_window_days[1]}d pre-close
                  </span>
                </div>

                {chartData.length > 0 ? (
                  <div className='mt-6 h-72 w-full'>
                    <ResponsiveContainer width='100%' height='100%'>
                      <BarChart
                        data={chartData}
                        margin={{ top: 10, right: 16, left: -12, bottom: 28 }}
                      >
                        <CartesianGrid
                          strokeDasharray='3 3'
                          stroke='var(--border)'
                          vertical={false}
                        />
                        <XAxis
                          dataKey='name'
                          tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                          angle={-18}
                          textAnchor='end'
                          interval={0}
                        />
                        <YAxis
                          domain={[0, 100]}
                          tickFormatter={(v) => `${v}%`}
                          tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                        />
                        <Tooltip
                          formatter={(value) => [`${value ?? 0}%`, 'Win Rate']}
                          contentStyle={{
                            borderRadius: '10px',
                            border: '1px solid var(--border)',
                            backgroundColor: 'var(--card)',
                            fontSize: '12px'
                          }}
                        />
                        <ReferenceLine
                          y={baselinePct}
                          stroke='var(--muted-foreground)'
                          strokeDasharray='4 4'
                          label={{
                            value: `Baseline ${baselinePct}%`,
                            position: 'insideTopRight',
                            fill: 'var(--muted-foreground)',
                            fontSize: 11
                          }}
                        />
                        <Bar
                          dataKey='winRatePct'
                          radius={[6, 6, 0, 0]}
                          maxBarSize={44}
                          shape={renderBacktestBarShape}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className='text-muted-foreground mt-8 text-center text-xs'>
                    No overlapping pre-close signals found in this dataset.
                  </p>
                )}
              </section>

              {/* Logistic Regression Feature Importance Table */}
              <section className='glass-card rounded-2xl p-6 lg:col-span-5'>
                <h2 className='text-foreground text-base font-semibold tracking-tight'>
                  Signal Lift &amp; LogReg Weights
                </h2>
                <p className='text-muted-foreground mt-0.5 text-xs'>
                  L2 Logistic Regression coefficients fitted across resolved deals.
                </p>

                <div className='mt-4 overflow-x-auto'>
                  <table className='w-full border-collapse text-left text-xs'>
                    <thead>
                      <tr className='border-border text-muted-foreground border-b font-mono text-[10px] uppercase'>
                        <th className='py-2 pr-2 font-medium'>Signal</th>
                        <th className='px-2 py-2 text-right font-medium'>Deals</th>
                        <th className='px-2 py-2 text-right font-medium'>Lift</th>
                        <th className='py-2 pl-2 text-right font-medium'>Weight</th>
                      </tr>
                    </thead>
                    <tbody className='divide-border/70 divide-y'>
                      {res.signal_breakdown.map((row) => (
                        <tr key={row.signal_type}>
                          <td className='text-foreground py-2.5 pr-2 font-medium'>
                            {formatSignalLabel(row.signal_type)}
                          </td>
                          <td className='text-muted-foreground px-2 py-2.5 text-right font-mono'>
                            {row.won_with_signal}/{row.deals_with_signal}
                          </td>
                          <td className='text-foreground px-2 py-2.5 text-right font-mono font-semibold'>
                            {row.lift_vs_baseline.toFixed(2)}x
                          </td>
                          <td className='py-2.5 pl-2 text-right font-mono'>
                            {row.model_weight !== null ? (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[11px] ${
                                  row.model_weight > 0
                                    ? 'bg-signal-active-soft text-signal-active'
                                    : 'bg-secondary text-muted-foreground'
                                }`}
                              >
                                {row.model_weight > 0 ? '+' : ''}
                                {row.model_weight.toFixed(2)}
                              </span>
                            ) : (
                              <span className='text-muted-foreground/75'>n/a</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            {/* Verified Matched Deal Examples */}
            {res.matched_examples.length > 0 && (
              <section className='glass-card rounded-2xl p-6'>
                <h2 className='text-foreground text-base font-semibold tracking-tight'>
                  Sample Resolved Pre-Close Deal Proofs
                </h2>
                <p className='text-muted-foreground mt-0.5 text-xs'>
                  Exact public-record signals observed prior to historical CRM close dates.
                </p>

                <div className='mt-4 grid gap-3 md:grid-cols-2'>
                  {res.matched_examples.slice(0, 6).map((ex, idx) => (
                    <div
                      key={`${ex.company_name}-${idx}`}
                      className='border-border bg-background rounded-xl border p-4'
                    >
                      <div className='flex items-start justify-between gap-2'>
                        <div>
                          <p className='text-foreground text-sm font-semibold'>
                            {ex.matched_canonical}
                          </p>
                          <p className='text-muted-foreground font-mono text-[11px]'>
                            Closed {formatShortMonospaceDate(ex.close_date)} ·{' '}
                            {formatUsd(ex.deal_value)}
                          </p>
                        </div>
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                            ex.outcome === 'won'
                              ? 'border-signal-active/30 bg-signal-active-soft text-signal-active'
                              : 'border-border bg-secondary text-muted-foreground'
                          }`}
                        >
                          {ex.outcome}
                        </span>
                      </div>

                      <div className='border-border/70 mt-3 space-y-1.5 border-t pt-2.5'>
                        {ex.pre_close_signals.map((sig) => (
                          <div
                            key={sig.id}
                            className='flex items-center justify-between gap-2 text-xs'
                          >
                            <span className='text-secondary-foreground truncate'>
                              <strong className='text-muted-foreground font-mono text-[10px] uppercase'>
                                {formatSignalLabel(sig.signal_type)}:
                              </strong>{' '}
                              {sig.title}
                            </span>
                            <span className='bg-card text-secondary-foreground shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px]'>
                              {sig.lead_days}d prior
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
