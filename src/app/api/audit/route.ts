import { NextRequest, NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/repository';
import type { ProspectListItem, Vertical } from '@/lib/db/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_VERTICALS: Vertical[] = ['healthcare', 'tech_infra', 'public_infra'];
const VALID_VERTICAL_SET = new Set<Vertical>(VALID_VERTICALS);

interface ExtractedIcp {
  sellerName: string;
  whatTheySell: string;
  targetBuyers: string[];
  verticals: Vertical[];
  keywords: string[];
  outreachAngle: string;
}

const VERTICAL_KEYWORD_BANK: Record<Vertical, string[]> = {
  healthcare: [
    'fda', 'clinical', 'trial', 'biotech', 'pharma', 'medical', 'device', 'patient',
    'hospital', 'health', 'diagnostic', 'regulatory', 'qms', 'hipaa', 'ehr', 'lab',
    'life sciences', 'therapeutic', 'cro', 'surgical', 'medtech'
  ],
  tech_infra: [
    'cloud', 'kubernetes', 'terraform', 'devops', 'security', 'soc 2', 'soc2', 'compliance',
    'observability', 'api', 'developer', 'infra', 'infrastructure', 'saas', 'ai', 'llm',
    'agent', 'mcp', 'cybersecurity', 'identity', 'sso', 'data', 'pipeline', 'github', 'ci/cd'
  ],
  public_infra: [
    'construction', 'contractor', 'federal', 'government', 'defense', 'dod', 'procurement',
    'logistics', 'fleet', 'freight', 'manufacturing', 'supply chain', 'energy', 'grid',
    'utilities', 'infrastructure', 'industrial', 'equipment', 'safety', 'osha', 'erp'
  ]
};

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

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

function stripHtmlToReadableText(html: string): { title: string; description: string; bodyText: string } {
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
    const resp = await fetch(url.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(7000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; RevenueIntelAuditBot/1.0)',
        Accept: 'text/html,application/xhtml+xml'
      }
    });
    if (!resp.ok) {
      return { status: 'fallback_domain_only', title: url.hostname, description: '', bodyText: '' };
    }
    const html = (await resp.text()).slice(0, 180_000);
    return { status: 'fetched', ...stripHtmlToReadableText(html) };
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
  const corpus = `${url.hostname} ${snapshot.title} ${snapshot.description} ${snapshot.bodyText}`.toLowerCase();

  const scores: Record<Vertical, { score: number; hits: string[] }> = {
    healthcare: { score: 0, hits: [] },
    tech_infra: { score: 0, hits: [] },
    public_infra: { score: 0, hits: [] }
  };

  for (const vertical of VALID_VERTICALS) {
    for (const kw of VERTICAL_KEYWORD_BANK[vertical]) {
      if (corpus.includes(kw)) {
        scores[vertical].score += 1;
        scores[vertical].hits.push(kw);
      }
    }
  }

  const ranked = VALID_VERTICALS
    .map((v) => ({ vertical: v, ...scores[v] }))
    .toSorted((a, b) => b.score - a.score);

  const topVerticals: Vertical[] =
    ranked[0].score > 0
      ? ranked.filter((r) => r.score > 0).slice(0, 2).map((r) => r.vertical)
      : ['tech_infra', 'healthcare', 'public_infra'];

  const matchedKeywords = Array.from(
    new Set(ranked.flatMap((r) => r.hits))
  ).slice(0, 8);

  const primary = topVerticals[0];
  const defaultBuyers: Record<Vertical, string[]> = {
    healthcare: ['VP of Clinical Operations', 'VP of Quality & Regulatory', 'Head of Commercialization'],
    tech_infra: ['VP of Engineering', 'CISO', 'Head of Platform & Infrastructure'],
    public_infra: ['VP of Operations', 'Director of Program Management', 'Chief Financial Officer']
  };

  const whatTheySell =
    snapshot.description ||
    snapshot.title ||
    `B2B software and operational solutions for ${primary.replace('_', ' ')} teams`;

  return {
    sellerName,
    whatTheySell: whatTheySell.slice(0, 220),
    targetBuyers: defaultBuyers[primary],
    verticals: topVerticals,
    keywords: matchedKeywords.length > 0 ? matchedKeywords : [primary.replace('_', ' '), 'compliance', 'operations'],
    outreachAngle: `Anchor outreach to verified public-record milestones opening budget for ${sellerName}.`
  };
}

async function extractIcpWithGemini(
  url: URL,
  snapshot: { title: string; description: string; bodyText: string }
): Promise<ExtractedIcp | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'REPLACE_WITH_YOUR_KEY') return null;

  const model = process.env.GEMINI_AUDIT_MODEL?.trim() || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const prompt = [
    'Analyze this B2B company website and return strict JSON describing what they sell and which of our three public-record verticals best match their buyers.',
    'Allowed verticals ONLY: "healthcare", "tech_infra", "public_infra".',
    'Return JSON with exact keys:',
    '{"sellerName": string, "whatTheySell": string (max 180 chars), "targetBuyers": string[] (2-4 job titles), "verticals": ("healthcare"|"tech_infra"|"public_infra")[] (1-2 best fits), "keywords": string[] (5-8 buyer trigger keywords), "outreachAngle": string (1 crisp sentence)}',
    '',
    `URL: ${url.toString()}`,
    `Title: ${snapshot.title}`,
    `Meta Description: ${snapshot.description}`,
    `Page Text Excerpt: ${snapshot.bodyText.slice(0, 2200)}`
  ].join('\n');

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(12_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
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

    const parsed = JSON.parse(rawText.replace(/^```(?:json)?\s*|\s*```$/g, '').trim()) as Partial<ExtractedIcp>;
    const cleanVerticals = (Array.isArray(parsed.verticals) ? parsed.verticals : []).filter(
      (v): v is Vertical => VALID_VERTICAL_SET.has(v as Vertical)
    );
    if (!parsed.sellerName || !parsed.whatTheySell || cleanVerticals.length === 0) {
      return null;
    }

    return {
      sellerName: String(parsed.sellerName).slice(0, 100),
      whatTheySell: String(parsed.whatTheySell).slice(0, 220),
      targetBuyers: Array.isArray(parsed.targetBuyers) && parsed.targetBuyers.length > 0
        ? parsed.targetBuyers.map(String).slice(0, 4)
        : ['VP of Operations', 'VP of Engineering'],
      verticals: cleanVerticals.slice(0, 2),
      keywords: Array.isArray(parsed.keywords)
        ? parsed.keywords.map(String).filter(Boolean).slice(0, 8)
        : [],
      outreachAngle: String(
        parsed.outreachAngle ?? 'Reach out referencing the exact operational trigger opening their buying window.'
      ).slice(0, 240)
    };
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  try {
    const body = (await request.json().catch(() => null)) as { url?: unknown; limit?: unknown } | null;
    if (!body || typeof body.url !== 'string') {
      return NextResponse.json({ error: 'Request body must include a valid "url" string.' }, { status: 400 });
    }

    const parsedUrl = normalizeInputUrl(body.url);
    if (!parsedUrl) {
      return NextResponse.json(
        { error: 'Enter a valid public website URL (e.g., datadoghq.com or veeva.com).' },
        { status: 400 }
      );
    }

    const limit =
      typeof body.limit === 'number' && Number.isFinite(body.limit)
        ? Math.min(6, Math.max(1, Math.round(body.limit)))
        : 3;

    const snapshot = await fetchWebsiteSnapshot(parsedUrl);
    const geminiIcp = await extractIcpWithGemini(parsedUrl, snapshot);
    const icp = geminiIcp ?? extractIcpDeterministic(parsedUrl, snapshot);
    const extractionMode = geminiIcp ? 'gemini-2.5-flash' : 'deterministic-fallback';

    const repo = getRepository();
    let matches: ProspectListItem[] = await repo.matchAccountsForIcp({
      verticals: icp.verticals,
      keywords: icp.keywords,
      limit
    });

    // Guarantee a full set of live accounts even if a narrow vertical has fewer than `limit` open windows
    if (matches.length < limit) {
      const fallback = await repo.matchAccountsForIcp({
        verticals: VALID_VERTICALS,
        keywords: icp.keywords,
        limit: limit + 3
      });
      const existingIds = new Set(matches.map((m) => m.company.id));
      for (const item of fallback) {
        if (!existingIds.has(item.company.id)) {
          matches.push(item);
          existingIds.add(item.company.id);
        }
        if (matches.length >= limit) break;
      }
    }

    return NextResponse.json({
      auditedUrl: parsedUrl.toString(),
      icp,
      matches,
      meta: {
        extractionMode,
        scrapeStatus: snapshot.status,
        latencyMs: Date.now() - startedAt
      }
    });
  } catch (error) {
    console.error('[POST /api/audit] Error:', error);
    return NextResponse.json(
      { error: 'Failed to run live buying-window audit.' },
      { status: 500 }
    );
  }
}
