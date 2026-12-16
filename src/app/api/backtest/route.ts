import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { NextRequest, NextResponse } from 'next/server';
import { runTsBacktestFallback } from '@/lib/backtest-ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const execFileAsync = promisify(execFile);
const MAX_CSV_BYTES = 5 * 1024 * 1024; // 5 MB
const WORKER_URL = (process.env.PIPELINE_WORKER_URL ?? 'http://127.0.0.1:8001').replace(/\/$/, '');

function clampLeadDays(raw: unknown, fallback: number, min: number, max: number): number {
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function resolvePythonInvocation(repoRoot: string): { cmd: string; baseArgs: string[] } {
  const pipelineDir = path.join(repoRoot, 'pipeline');
  const scriptPath = path.join(pipelineDir, 'backtest.py');

  const unixPython = path.join(pipelineDir, '.venv', 'bin', 'python');
  const winPython = path.join(pipelineDir, '.venv', 'Scripts', 'python.exe');
  if (existsSync(unixPython)) return { cmd: unixPython, baseArgs: [scriptPath] };
  if (existsSync(winPython)) return { cmd: winPython, baseArgs: [scriptPath] };
  return { cmd: 'uv', baseArgs: ['run', '--project', pipelineDir, 'python', scriptPath] };
}

async function tryWarmFastApiWorker(payload: {
  useSample: boolean;
  csvText?: string;
  minLeadDays: number;
  maxLeadDays: number;
  persist: boolean;
}): Promise<
  { ok: true; data: unknown } | { ok: false; clientError?: { status: number; message: string } }
> {
  try {
    const resp = await fetch(`${WORKER_URL}/backtest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000)
    });

    if (resp.status >= 400 && resp.status < 500) {
      const errBody = (await resp.json().catch(() => null)) as { detail?: string } | null;
      return {
        ok: false,
        clientError: { status: resp.status, message: errBody?.detail ?? 'Invalid backtest input.' }
      };
    }
    if (!resp.ok) return { ok: false };

    return { ok: true, data: await resp.json() };
  } catch {
    // Worker offline or unreachable -> cleanly fall back to subprocess
    return { ok: false };
  }
}

async function executeBacktesterSubprocess(options: {
  csvPath: string;
  generateSample?: boolean;
  minLeadDays: number;
  maxLeadDays: number;
  persist: boolean;
}) {
  const repoRoot = process.cwd();
  const { cmd, baseArgs } = resolvePythonInvocation(repoRoot);

  const args = [...baseArgs];
  if (options.generateSample) args.push('--generate-sample', options.csvPath);
  args.push(
    '--csv',
    options.csvPath,
    '--min-lead-days',
    String(options.minLeadDays),
    '--max-lead-days',
    String(options.maxLeadDays),
    '--json'
  );
  if (options.persist) args.push('--persist');

  const { stdout, stderr } = await execFileAsync(cmd, args, {
    cwd: repoRoot,
    timeout: 30_000,
    maxBuffer: 10 * 1024 * 1024
  });

  const trimmed = stdout.trim();
  if (!trimmed) throw new Error(stderr.trim() || 'Backtester returned empty stdout.');
  return JSON.parse(trimmed);
}

export async function GET(request: NextRequest) {
  try {
    const samplePath = path.join(process.cwd(), 'data', 'sample_crm_deals.csv');
    const sampleExists = existsSync(samplePath);
    const runSample = request.nextUrl.searchParams.get('runSample') === 'true';

    if (!runSample) {
      return NextResponse.json({
        sampleAvailable: sampleExists,
        workerUrl: WORKER_URL,
        requiredColumns: ['company_name', 'outcome', 'close_date', 'deal_value']
      });
    }

    const t0 = Date.now();
    const warm = await tryWarmFastApiWorker({
      useSample: true,
      minLeadDays: 15,
      maxLeadDays: 180,
      persist: false
    });
    if (warm.ok) return NextResponse.json(warm.data);

    try {
      const result = await executeBacktesterSubprocess({
        csvPath: samplePath,
        generateSample: !sampleExists,
        minLeadDays: 15,
        maxLeadDays: 180,
        persist: false
      });

      return NextResponse.json({
        mode: 'sample',
        result,
        meta: { executionMode: 'subprocess-fallback', totalLatencyMs: Date.now() - t0 }
      });
    } catch (subErr) {
      if (process.env.DB_BACKEND?.trim().toLowerCase() === 'supabase') {
        const result = await runTsBacktestFallback({
          useSample: true,
          minLeadDays: 15,
          maxLeadDays: 180
        });
        return NextResponse.json({
          mode: 'sample',
          result,
          meta: { executionMode: 'typescript-serverless-fallback', totalLatencyMs: Date.now() - t0 }
        });
      }
      throw subErr;
    }
  } catch (error) {
    console.error('[GET /api/backtest] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to execute sample backtest.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const t0 = Date.now();
  let tempDir: string | null = null;

  try {
    const contentType = request.headers.get('content-type') ?? '';
    const samplePath = path.join(process.cwd(), 'data', 'sample_crm_deals.csv');

    let useSample = false;
    let csvText: string | undefined;
    let minLeadDays = 15;
    let maxLeadDays = 180;
    let persist = false;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file');
      minLeadDays = clampLeadDays(formData.get('minLeadDays'), 15, 1, 90);
      maxLeadDays = clampLeadDays(formData.get('maxLeadDays'), 180, 30, 365);
      persist = String(formData.get('persist') ?? '').toLowerCase() === 'true';

      if (!(file instanceof File) || file.size === 0) {
        return NextResponse.json(
          { error: 'Attach a non-empty CSV file under form field "file".' },
          { status: 400 }
        );
      }
      if (file.size > MAX_CSV_BYTES) {
        return NextResponse.json({ error: 'CSV file exceeds 5 MB limit.' }, { status: 413 });
      }
      csvText = await file.text();
    } else {
      const body = (await request.json().catch(() => null)) as {
        useSample?: boolean;
        csvText?: string;
        minLeadDays?: number;
        maxLeadDays?: number;
        persist?: boolean;
      } | null;

      if (!body) {
        return NextResponse.json(
          {
            error:
              'Send multipart/form-data with a CSV file, or JSON with { useSample: true } / { csvText }.'
          },
          { status: 400 }
        );
      }

      minLeadDays = clampLeadDays(body.minLeadDays, 15, 1, 90);
      maxLeadDays = clampLeadDays(body.maxLeadDays, 180, 30, 365);
      persist = Boolean(body.persist);
      useSample = Boolean(body.useSample);

      if (!useSample) {
        if (typeof body.csvText !== 'string' || body.csvText.trim().length === 0) {
          return NextResponse.json(
            { error: 'Provide either { "useSample": true } or a non-empty "csvText" string.' },
            { status: 400 }
          );
        }
        if (Buffer.byteLength(body.csvText, 'utf8') > MAX_CSV_BYTES) {
          return NextResponse.json({ error: 'CSV payload exceeds 5 MB limit.' }, { status: 413 });
        }
        csvText = body.csvText;
      }
    }

    if (minLeadDays >= maxLeadDays) {
      return NextResponse.json(
        { error: 'minLeadDays must be strictly less than maxLeadDays.' },
        { status: 400 }
      );
    }

    // 1. Fast path: hit warm persistent FastAPI worker (~10-25ms)
    const warm = await tryWarmFastApiWorker({
      useSample,
      csvText,
      minLeadDays,
      maxLeadDays,
      persist
    });
    if (warm.ok) return NextResponse.json(warm.data);
    if (warm.clientError) {
      return NextResponse.json(
        { error: warm.clientError.message },
        { status: warm.clientError.status }
      );
    }

    // 2. Fallback path: isolated Python subprocess if local FastAPI worker isn't running
    let csvPath = samplePath;
    let generateSample = false;

    if (useSample) {
      generateSample = !existsSync(samplePath);
    } else {
      tempDir = await mkdtemp(path.join(os.tmpdir(), 'revintel-backtest-'));
      csvPath = path.join(tempDir, 'uploaded_crm.csv');
      await writeFile(csvPath, csvText ?? '', 'utf8');
    }

    try {
      const result = await executeBacktesterSubprocess({
        csvPath,
        generateSample,
        minLeadDays,
        maxLeadDays,
        persist
      });

      return NextResponse.json({
        mode: useSample ? 'sample' : 'upload',
        result,
        meta: { executionMode: 'subprocess-fallback', totalLatencyMs: Date.now() - t0 }
      });
    } catch (subErr) {
      if (process.env.DB_BACKEND?.trim().toLowerCase() === 'supabase') {
        const result = await runTsBacktestFallback({
          useSample,
          csvText,
          minLeadDays,
          maxLeadDays
        });
        return NextResponse.json({
          mode: useSample ? 'sample' : 'upload',
          result,
          meta: { executionMode: 'typescript-serverless-fallback', totalLatencyMs: Date.now() - t0 }
        });
      }
      throw subErr;
    }
  } catch (error) {
    console.error('[POST /api/backtest] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Backtest execution failed.' },
      { status: 500 }
    );
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
