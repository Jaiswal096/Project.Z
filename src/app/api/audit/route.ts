import { NextRequest, NextResponse } from 'next/server';
import { formatShortMonospaceDate, formatSignalLabel } from '@/features/audit/types';
import { getRepository } from '@/lib/db/repository';
import { isPrivateOrBlockedHost, safeOutboundFetch } from '@/lib/ssrf';
import type { ProspectListItem, Vertical } from '@/lib/db/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEALTHCARE_VERTICAL: Vertical[] = ['healthcare'];

const RATE_LIMIT_MAX_REQUESTS = 12;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const AUDIT_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const AUDIT_CACHE_MAX_ENTRIES = 120;

interface ExtractedIcp {
  sellerName: string;
  whatTheySell: string;
  targetBuyers: string[];
  verticals: Vertical[];
  keywords: string[];
  outreachAngle: string;
}

interface AuditMatchWithOpener extends ProspectListItem {
  personalizedOpener: string;
}

interface CachedAuditEntry {
  expiresAt: number;
  auditedUrl: string;
  icp: ExtractedIcp;
  matches: AuditMatchWithOpener[];
  extractionMode: string;
  scrapeStatus: string;
}

const globalForAudit = globalThis as unknown as {
  revIntelAuditRateLimits?: Map<string, number[]>;
  revIntelAuditCache?: Map<string, CachedAuditEntry>;
};

function getRateLimitMap(): Map<string, number[]> {
  if (!globalForAudit.revIntelAuditRateLimits) {
    globalForAudit.revIntelAuditRateLimits = new Map();
  }
  return globalForAudit.revIntelAuditRateLimits;
}

function getAuditCacheMap(): Map<string, CachedAuditEntry> {
  if (!globalForAudit.revIntelAuditCache) {
    globalForAudit.revIntelAuditCache = new Map();
  }
  return globalForAudit.revIntelAuditCache;
}

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function checkAndRecordRateLimit(
  ip: string,
  nowMs: number
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const store = getRateLimitMap();
  if (store.size > 2000) {
    store.clear();
  }
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const recent = (store.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldestMs = recent[0] ?? nowMs;
    const retryAfterSec = Math.max(1, Math.ceil((oldestMs + RATE_LIMIT_WINDOW_MS - nowMs) / 1000));
    store.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(nowMs);
  store.set(ip, recent);
  return { allowed: true };
}

const HEALTHCARE_KEYWORDS = [
  'fda',
  '510k',
  '510(k)',
  'pma',
  'de novo',
  'clinical',
  'trial',
  'phase 3',
  'phase 2',
  'biotech',
  'pharma',
  'biopharma',
  'medical',
  'device',
  'medtech',
  'hospital',
  'diagnostic',
  'regulatory',
  'qms',
  'capa',
  'cgmp',
  'recall',
  'eclinical',
  'cro',
  'rwe',
  'patient',
  'surgical',
  'life sciences',
  'therapeutic'
] as const;

function normalizeInputUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 300) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname.includes('.') || isPrivateOrBlockedHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function stripHtmlToReadableText(html: string): {
  title: string;
  description: string;
  bodyText: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    title: (titleMatch?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 180),
    description: (descMatch?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 320),
    bodyText: cleaned.slice(0, 3500)
  };
}

async function fetchWebsiteSnapshot(url: URL): Promise<{
  status: 'fetched' | 'fallback_domain_only';
  title: string;
  description: string;
  bodyText: string;
}> {
  try {
    const resp = await safeOutboundFetch(url, {
      allowedProtocols: ['http:', 'https:'],
      maxRedirects: 3,
      init: {
        method: 'GET',
        signal: AbortSignal.timeout(450),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9'
        }
      }
    });
    if (!resp || !resp.ok) {
      return { status: 'fallback_domain_only', title: url.hostname, description: '', bodyText: '' };
    }
    const html = (await resp.text()).slice(0, 80_000);
    const parsed = stripHtmlToReadableText(html);
    if (parsed.bodyText.length < 200) {
      return {
        status: 'fallback_domain_only',
        title: parsed.title || url.hostname,
        description: parsed.description,
        bodyText: parsed.bodyText
      };
    }
    return { status: 'fetched', ...parsed };
  } catch {
    return { status: 'fallback_domain_only', title: url.hostname, description: '', bodyText: '' };
  }
}

function extractIcpDeterministic(
  url: URL,
  snapshot: { title: string; description: string; bodyText: string }
): ExtractedIcp {
  const brand = url.hostname.replace(/^www\./, '').split('.')[0] ?? url.hostname;
  const sellerName = brand.charAt(0).toUpperCase() + brand.slice(1);
  const corpus =
    `${url.hostname} ${snapshot.title} ${snapshot.description} ${snapshot.bodyText}`.toLowerCase();

  const matchedKeywords = HEALTHCARE_KEYWORDS.filter((kw) => {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(corpus);
  }).slice(0, 8);

  const normalizedKeywords =
    matchedKeywords.length >= 2
      ? matchedKeywords
      : Array.from(
          new Set([...matchedKeywords, '510(k)', 'pma', 'clinical', 'qms', 'recall'])
        ).slice(0, 6);

  const whatTheySell =
    snapshot.description ||
    snapshot.title ||
    'Commercial technology and operational solutions for MedTech & BioPharma teams';

  return {
    sellerName,
    whatTheySell: whatTheySell.slice(0, 220),
    targetBuyers: [
      'VP of Clinical Operations',
      'VP of Quality & Regulatory',
      'Head of Commercialization'
    ],
    verticals: HEALTHCARE_VERTICAL,
    keywords: normalizedKeywords,
    outreachAngle: `Anchor outreach to verified FDA clearances, PMA approvals, recalls, or Phase 2/3 clinical milestones opening budget for ${sellerName}.`
  };
}

async function extractIcpWithGemini(
  url: URL,
  snapshot: { status: string; title: string; description: string; bodyText: string }
): Promise<ExtractedIcp | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'REPLACE_WITH_YOUR_KEY') return null;

  const brand = url.hostname.replace(/^www\./, '').split('.')[0] ?? url.hostname;
  const model = process.env.GEMINI_AUDIT_MODEL?.trim() || 'gemini-3.5-flash-lite';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const sparseMode = snapshot.status !== 'fetched' || snapshot.bodyText.length < 200;
  const contextLine = sparseMode
    ? `Direct HTML scraping was limited by bot protection or sparse text (${snapshot.bodyText.length} chars). Infer ${brand}'s real B2B positioning, buyers, and matching verticals from the domain '${url.hostname}' and metadata below.`
    : `Page Text Excerpt: ${snapshot.bodyText.slice(0, 2200)}`;

  const prompt = [
    'Analyze this B2B company website for how they sell into MedTech, BioPharma, CRO, or eClinical buyers, and return strict JSON.',
    'Target vertical MUST be ["healthcare"].',
    'Return JSON with exact keys:',
    '{"sellerName": string, "whatTheySell": string (max 160 chars), "targetBuyers": string[] (2-4 MedTech/BioPharma buyer job titles), "verticals": ["healthcare"], "keywords": string[] (5-7 concise single/two-word trigger tokens such as "clinical", "phase 3", "510(k)", "pma", "recall", "qms", "cgmp", "surgical", "cardiac", "oncology", "diagnostic"), "outreachAngle": string (1 crisp sentence)}',
    '',
    `URL: ${url.toString()}`,
    `Brand Host: ${url.hostname}`,
    `Title: ${snapshot.title}`,
    `Meta Description: ${snapshot.description}`,
    contextLine
  ].join('\n');

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(1550),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 260,
          responseMimeType: 'application/json'
        }
      })
    });
    if (!resp.ok) return null;

    const payload = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;

    const parsed = JSON.parse(
      rawText.replace(/^```(?:json)?\s*|\s*```$/g, '').trim()
    ) as Partial<ExtractedIcp>;
    if (!parsed.sellerName || !parsed.whatTheySell) {
      return null;
    }

    return {
      sellerName: String(parsed.sellerName).slice(0, 100),
      whatTheySell: String(parsed.whatTheySell).slice(0, 220),
      targetBuyers:
        Array.isArray(parsed.targetBuyers) && parsed.targetBuyers.length > 0
          ? parsed.targetBuyers.map(String).slice(0, 4)
          : ['VP of Clinical Operations', 'VP of Quality & Regulatory'],
      verticals: HEALTHCARE_VERTICAL,
      keywords: Array.isArray(parsed.keywords)
        ? parsed.keywords.map(String).filter(Boolean).slice(0, 8)
        : [],
      outreachAngle: String(
        parsed.outreachAngle ??
          'Reach out referencing the exact operational trigger opening their buying window.'
      ).slice(0, 240)
    };
  } catch {
    return null;
  }
}

function buildPersonalizedOpener(icp: ExtractedIcp, item: ProspectListItem): string {
  const latest = item.recentSignals[0];
  const buyerRole =
    item.activeWindow.decisionMakerRoles[0] ?? icp.targetBuyers[0] ?? 'Operations Lead';

  if (latest) {
    const dated = formatShortMonospaceDate(latest.eventDate);
    const sigLabel = formatSignalLabel(latest.signalType);
    return `Noticed ${item.company.canonicalName} recorded "${latest.title}" (${sigLabel}, ${dated}). That milestone typically creates immediate workload for your ${buyerRole} team—${icp.sellerName} helps with ${icp.whatTheySell.charAt(0).toLowerCase()}${icp.whatTheySell.slice(1).replace(/\.$/, '')}. Worth a 15-minute look while this window is active?`;
  }

  return `${item.company.canonicalName} currently shows an active ${Math.round(item.activeWindow.confidenceScore * 100)}% confidence buying window for ${buyerRole} priorities. ${icp.outreachAngle}`;
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  try {
    const clientIp = getClientIp(request);
    const rate = checkAndRecordRateLimit(clientIp, startedAt);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Rate limit reached (12 live audits per hour). Please wait ${rate.retryAfterSec}s before running another audit.`
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSec) }
        }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      url?: unknown;
      limit?: unknown;
    } | null;
    if (!body || typeof body.url !== 'string') {
      return NextResponse.json(
        { error: 'Request body must include a valid "url" string.' },
        { status: 400 }
      );
    }

    const parsedUrl = normalizeInputUrl(body.url);
    if (!parsedUrl) {
      return NextResponse.json(
        { error: 'Enter a valid public website URL (e.g., medtronic.com or veeva.com).' },
        { status: 400 }
      );
    }

    const limit =
      typeof body.limit === 'number' && Number.isFinite(body.limit)
        ? Math.min(6, Math.max(1, Math.round(body.limit)))
        : 3;

    const cacheKey = `${parsedUrl.hostname.replace(/^www\./, '').toLowerCase()}:${limit}`;
    const cache = getAuditCacheMap();
    const cachedHit = cache.get(cacheKey);
    if (cachedHit && cachedHit.expiresAt > Date.now()) {
      return NextResponse.json({
        auditedUrl: cachedHit.auditedUrl,
        icp: cachedHit.icp,
        matches: cachedHit.matches,
        meta: {
          extractionMode: cachedHit.extractionMode,
          scrapeStatus: cachedHit.scrapeStatus,
          latencyMs: Math.max(1, Date.now() - startedAt),
          cached: true
        }
      });
    }

    const snapshot = await fetchWebsiteSnapshot(parsedUrl);
    const geminiIcp = await extractIcpWithGemini(parsedUrl, snapshot);
    const icp = geminiIcp ?? extractIcpDeterministic(parsedUrl, snapshot);
    const extractionMode = geminiIcp ? 'signalledger-ai' : 'signalledger-heuristic';

    const repo = getRepository();
    const rawMatches: ProspectListItem[] = await repo.matchAccountsForIcp({
      verticals: HEALTHCARE_VERTICAL,
      keywords: icp.keywords,
      limit
    });

    // Guarantee a full set of `limit` distinct Healthcare accounts
    if (rawMatches.length < limit) {
      const fallback = await repo.matchAccountsForIcp({
        verticals: HEALTHCARE_VERTICAL,
        keywords: [],
        limit: limit + 4
      });
      const existingIds = new Set(rawMatches.map((m) => m.company.id));
      for (const item of fallback) {
        if (!existingIds.has(item.company.id)) {
          rawMatches.push(item);
          existingIds.add(item.company.id);
        }
        if (rawMatches.length >= limit) break;
      }
    }

    const matches: AuditMatchWithOpener[] = rawMatches.map((item) => ({
      ...item,
      personalizedOpener: buildPersonalizedOpener(icp, item)
    }));

    const ttlMs = geminiIcp ? AUDIT_CACHE_TTL_MS : 60_000;
    if (matches.length > 0) {
      if (cache.size >= AUDIT_CACHE_MAX_ENTRIES) {
        const firstKey = cache.keys().next().value;
        if (firstKey) cache.delete(firstKey);
      }
      cache.set(cacheKey, {
        expiresAt: Date.now() + ttlMs,
        auditedUrl: parsedUrl.toString(),
        icp,
        matches,
        extractionMode,
        scrapeStatus: snapshot.status
      });
    }

    return NextResponse.json({
      auditedUrl: parsedUrl.toString(),
      icp,
      matches,
      meta: {
        extractionMode,
        scrapeStatus: snapshot.status,
        latencyMs: Date.now() - startedAt,
        cached: false
      }
    });
  } catch (error) {
    console.error('[POST /api/audit] Error:', error);
    return NextResponse.json({ error: 'Failed to run live buying-window audit.' }, { status: 500 });
  }
}
