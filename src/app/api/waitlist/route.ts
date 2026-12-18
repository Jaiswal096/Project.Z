import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RATE_LIMIT_MAX_REQUESTS = 5;

const rateLimitStore = new Map<string, number[]>();

function getClientIp(request: NextRequest): string {
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (rateLimitStore.get(ip) ?? []).filter((ts) => ts > cutoff);

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    rateLimitStore.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  rateLimitStore.set(ip, recent);

  if (rateLimitStore.size > 1000) {
    for (const [key, timestamps] of rateLimitStore.entries()) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        rateLimitStore.delete(key);
      }
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

function normalizeOptionalText(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function normalizeDomain(value: unknown): string | null {
  const raw = normalizeOptionalText(value, 255);
  if (!raw) return null;
  return (
    raw
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split('/')[0]
      ?.toLowerCase() || null
  );
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many waitlist submissions from this IP. Please try again shortly.' },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSec) }
        }
      );
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const rawEmail = typeof body.workEmail === 'string' ? body.workEmail.trim().toLowerCase() : '';
    if (!rawEmail || rawEmail.length > 254 || !EMAIL_RE.test(rawEmail)) {
      return NextResponse.json(
        { error: 'Please enter a valid work email address.' },
        { status: 400 }
      );
    }

    const companyDomain = normalizeDomain(body.companyDomain);
    const role = normalizeOptionalText(body.role, 120);
    const primaryGoal = normalizeOptionalText(body.primaryGoal, 500);
    const sourcePage = normalizeOptionalText(body.sourcePage, 120) ?? '/';

    const admin = getSupabaseAdmin();
    const { error } = await admin.from('waitlist_leads').insert({
      work_email: rawEmail,
      company_domain: companyDomain,
      role,
      primary_goal: primaryGoal,
      source_page: sourcePage
    });

    if (error) {
      if (error.code === '23505') {
        return NextResponse.json({ ok: true, alreadyJoined: true });
      }
      console.error('[POST /api/waitlist] Supabase insert error:', error);
      return NextResponse.json(
        { error: 'Unable to save request right now. Please try again.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, alreadyJoined: false });
  } catch (err) {
    console.error('[POST /api/waitlist] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Unable to process waitlist request right now.' },
      { status: 500 }
    );
  }
}
