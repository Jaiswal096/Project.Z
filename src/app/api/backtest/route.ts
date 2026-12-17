import { NextRequest, NextResponse } from 'next/server';
import { runTsBacktest } from '@/lib/backtest/ts-engine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_CSV_BYTES = 5 * 1024 * 1024; // 5 MB
const WORKER_URL = process.env.PIPELINE_WORKER_URL?.trim().replace(/\/$/, '') || '';

function clampLeadDays(raw: unknown, fallback: number, min: number, max: number): number {
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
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
  if (!WORKER_URL) return { ok: false };

  try {
    const resp = await fetch(`${WORKER_URL}/backtest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12_000)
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
    return { ok: false };
  }
}

export async function GET(request: NextRequest) {
  try {
    const runSample = request.nextUrl.searchParams.get('runSample') === 'true';
    if (!runSample) {
      return NextResponse.json({
        engine: 'signal-engine',
        sampleAvailable: true,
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

    const result = await runTsBacktest({ useSample: true, minLeadDays: 15, maxLeadDays: 180 });
    return NextResponse.json({
      mode: 'sample',
      result,
      meta: { executionMode: 'signal-engine', totalLatencyMs: Date.now() - t0 }
    });
  } catch (error) {
    console.error('[GET /api/backtest] Error:', error);
    return NextResponse.json({ error: 'Sample backtest failed.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const t0 = Date.now();

  try {
    const contentType = request.headers.get('content-type') ?? '';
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

    // 1. Optional warm FastAPI worker (local or Cloud Run)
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
        { error: 'Invalid CSV format or backtest parameters.' },
        { status: warm.clientError.status }
      );
    }

    // 2. Native Pure-TypeScript Serverless Backtester
    const result = await runTsBacktest({ useSample, csvText, minLeadDays, maxLeadDays });

    return NextResponse.json({
      mode: useSample ? 'sample' : 'upload',
      result,
      meta: {
        executionMode: 'signal-engine',
        totalLatencyMs: Date.now() - t0
      }
    });
  } catch (error) {
    console.error('[POST /api/backtest] Error:', error);
    if (
      error instanceof Error &&
      (error.message.startsWith('CSV must include headers') ||
        error.message.startsWith('No valid CRM deals'))
    ) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: 'Backtest execution failed.' }, { status: 500 });
  }
}
