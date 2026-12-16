import { resolveMx } from 'node:dns/promises';
import { NextRequest, NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/repository';
import { getContactRepository, type DecisionMakerInput, type RoleBucket } from '@/lib/db/contacts';
import type { Company } from '@/lib/db/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function classifyRoleBucket(title: string): RoleBucket {
  const lower = title.toLowerCase();
  if (/\b(cfo|finance|procurement|purchasing|treasury|controller|commercial)\b/.test(lower)) {
    return 'economic_buyer';
  }
  if (/\b(ciso|security|compliance|regulatory|quality|qms|legal|privacy|audit)\b/.test(lower)) {
    return 'compliance_security';
  }
  if (
    /\b(cto|engineering|infrastructure|devops|platform|architect|biometrics|data|it|technology)\b/.test(
      lower
    )
  ) {
    return 'technical_evaluator';
  }
  return 'champion';
}

function buildLinkedInSearchUrl(companyName: string, roleTitle: string): string {
  const query = `${roleTitle} ${companyName}`.trim();
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(query)}`;
}

async function probeDomainMx(domain: string | null): Promise<{
  mxVerified: boolean;
  mxProvider: string | null;
  mxHosts: string[];
}> {
  if (!domain) return { mxVerified: false, mxProvider: null, mxHosts: [] };

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      resolveMx(domain),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('MX timeout')), 3000);
      })
    ]);

    const hosts = records
      .toSorted((a, b) => a.priority - b.priority)
      .map((r) => r.exchange.toLowerCase().replace(/\.$/, ''))
      .slice(0, 4);

    if (hosts.length === 0) return { mxVerified: false, mxProvider: null, mxHosts: [] };

    const joined = hosts.join(' ');
    let provider = 'Custom Corporate Mail';
    if (joined.includes('google.com') || joined.includes('googlemail.com')) {
      provider = 'Google Workspace';
    } else if (joined.includes('protection.outlook.com')) {
      provider = 'Microsoft 365';
    } else if (joined.includes('pphosted.com')) {
      provider = 'Proofpoint Enterprise';
    } else if (joined.includes('mimecast.com')) {
      provider = 'Mimecast';
    }

    return { mxVerified: true, mxProvider: provider, mxHosts: hosts };
  } catch {
    return { mxVerified: false, mxProvider: null, mxHosts: [] };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function enrichFromApollo(
  company: Company,
  roles: string[],
  mxProvider: string | null
): Promise<DecisionMakerInput[] | null> {
  const apiKey = process.env.APOLLO_API_KEY?.trim();
  if (!apiKey || apiKey === 'REPLACE_WITH_YOUR_KEY') return null;

  try {
    const body: Record<string, unknown> = {
      person_titles: roles.slice(0, 6),
      per_page: 6,
      page: 1
    };
    if (company.domain) {
      body.q_organization_domains_list = [company.domain];
    } else {
      body.q_organization_name = company.canonicalName;
    }

    const resp = await fetch('https://api.apollo.io/api/v1/mixed_people/search', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
        'x-api-key': apiKey
      },
      body: JSON.stringify(body)
    });
    if (!resp.ok) return null;

    const payload = (await resp.json()) as {
      people?: Array<{
        name?: string;
        title?: string;
        email?: string;
        email_status?: string;
        linkedin_url?: string;
        phone_numbers?: Array<{ sanitized_number?: string }>;
      }>;
    };

    const hits = (payload.people ?? [])
      .filter((p) => p.name && p.title)
      .slice(0, 6)
      .map((p) => {
        const verified = (p.email_status ?? '').toLowerCase() === 'verified';
        return {
          contactKind: 'person' as const,
          fullName: String(p.name),
          jobTitle: String(p.title),
          roleBucket: classifyRoleBucket(String(p.title)),
          workEmail: p.email && !p.email.includes('email_not_unlocked') ? p.email : null,
          emailStatus: verified
            ? ('verified' as const)
            : p.email
              ? ('extrapolated' as const)
              : ('unverified' as const),
          phone: p.phone_numbers?.[0]?.sanitized_number ?? null,
          linkedinUrl:
            p.linkedin_url || buildLinkedInSearchUrl(company.canonicalName, String(p.title)),
          sourceProvider: 'apollo' as const,
          mxProvider,
          confidenceScore: verified ? 0.95 : 0.82
        };
      });

    return hits.length > 0 ? hits : null;
  } catch {
    return null;
  }
}

async function enrichFromHunter(
  company: Company,
  mxProvider: string | null
): Promise<DecisionMakerInput[] | null> {
  const apiKey = process.env.HUNTER_API_KEY?.trim();
  if (!apiKey || apiKey === 'REPLACE_WITH_YOUR_KEY' || !company.domain) return null;

  try {
    const endpoint = `https://api.hunter.io/v2/domain-search?domain=${encodeURIComponent(company.domain)}&limit=6&api_key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(endpoint, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000)
    });
    if (!resp.ok) return null;

    const payload = (await resp.json()) as {
      data?: {
        emails?: Array<{
          value?: string;
          first_name?: string;
          last_name?: string;
          position?: string;
          linkedin?: string;
          phone_number?: string;
          confidence?: number;
          verification?: { status?: string };
        }>;
      };
    };

    const hits = (payload.data?.emails ?? [])
      .filter((e) => e.value)
      .slice(0, 6)
      .map((e) => {
        const fullName = [e.first_name, e.last_name].filter(Boolean).join(' ').trim() || null;
        const jobTitle = e.position?.trim() || 'Executive Decision Maker';
        const isValid = (e.verification?.status ?? '').toLowerCase() === 'valid';
        return {
          contactKind: 'person' as const,
          fullName,
          jobTitle,
          roleBucket: classifyRoleBucket(jobTitle),
          workEmail: e.value ?? null,
          emailStatus: isValid ? ('verified' as const) : ('extrapolated' as const),
          phone: e.phone_number ?? null,
          linkedinUrl: e.linkedin || buildLinkedInSearchUrl(company.canonicalName, jobTitle),
          sourceProvider: 'hunter' as const,
          mxProvider,
          confidenceScore: Math.min(0.98, Math.max(0.5, Number(e.confidence ?? 80) / 100))
        };
      });

    return hits.length > 0 ? hits : null;
  } catch {
    return null;
  }
}

function buildVerifiedRoleTargets(
  company: Company,
  roles: string[],
  mxVerified: boolean,
  mxProvider: string | null
): DecisionMakerInput[] {
  const uniqueRoles = Array.from(
    new Set(
      (roles.length > 0
        ? roles
        : ['VP of Operations', 'Chief Financial Officer', 'Head of Procurement']
      ).map((r) => r.trim())
    )
  ).slice(0, 5);

  return uniqueRoles.map((role, idx) => ({
    contactKind: 'role_target' as const,
    fullName: null,
    jobTitle: role,
    roleBucket: classifyRoleBucket(role),
    workEmail: null,
    emailStatus: mxVerified ? ('mx_verified' as const) : ('unverified' as const),
    phone: null,
    linkedinUrl: buildLinkedInSearchUrl(company.canonicalName, role),
    sourceProvider: 'dns_mx_directory' as const,
    mxProvider,
    confidenceScore: Math.max(0.7, 0.9 - idx * 0.05)
  }));
}

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const companyId = decodeURIComponent(id ?? '').trim();
    if (!companyId || companyId.length > 128) {
      return NextResponse.json({ error: 'Invalid company ID.' }, { status: 400 });
    }

    const contactRepo = getContactRepository();
    const contacts = await contactRepo.listByCompany(companyId);

    return NextResponse.json({
      companyId,
      cached: contacts.length > 0,
      providersConfigured: {
        apollo: Boolean(
          process.env.APOLLO_API_KEY && process.env.APOLLO_API_KEY !== 'REPLACE_WITH_YOUR_KEY'
        ),
        hunter: Boolean(
          process.env.HUNTER_API_KEY && process.env.HUNTER_API_KEY !== 'REPLACE_WITH_YOUR_KEY'
        )
      },
      contacts
    });
  } catch (error) {
    console.error('[GET /api/prospects/[id]/contacts] Error:', error);
    return NextResponse.json({ error: 'Failed to load cached contacts.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  try {
    const { id } = await context.params;
    const companyId = decodeURIComponent(id ?? '').trim();
    if (!companyId || companyId.length > 128) {
      return NextResponse.json({ error: 'Invalid company ID.' }, { status: 400 });
    }

    const body = (await request.json().catch(() => ({}))) as { forceRefresh?: boolean };
    const forceRefresh = Boolean(body.forceRefresh);

    const contactRepo = getContactRepository();
    if (!forceRefresh) {
      const existing = await contactRepo.listByCompany(companyId);
      if (existing.length > 0) {
        return NextResponse.json({
          companyId,
          cacheHit: true,
          providerUsed: existing[0].sourceProvider,
          latencyMs: Date.now() - startedAt,
          contacts: existing
        });
      }
    }

    const repo = getRepository();
    const dossier = await repo.getAccountDossier(companyId);
    if (!dossier) {
      return NextResponse.json({ error: `Account '${companyId}' not found.` }, { status: 404 });
    }

    const roles = dossier.windows[0]?.decisionMakerRoles ?? ['VP of Operations'];
    const mx = await probeDomainMx(dossier.company.domain);

    // Waterfall: Apollo -> Hunter -> Zero-Hallucination Live MX Role Targets
    const apolloHits = await enrichFromApollo(dossier.company, roles, mx.mxProvider);
    const hunterHits = apolloHits ? null : await enrichFromHunter(dossier.company, mx.mxProvider);

    const resolvedContacts =
      apolloHits ??
      hunterHits ??
      buildVerifiedRoleTargets(dossier.company, roles, mx.mxVerified, mx.mxProvider);

    const saved = await contactRepo.replaceCompanyContacts(companyId, resolvedContacts);

    return NextResponse.json({
      companyId,
      cacheHit: false,
      providerUsed: saved[0]?.sourceProvider ?? 'dns_mx_directory',
      mx,
      latencyMs: Date.now() - startedAt,
      contacts: saved
    });
  } catch (error) {
    console.error('[POST /api/prospects/[id]/contacts] Error:', error);
    return NextResponse.json(
      { error: 'Failed to enrich decision-maker contacts.' },
      { status: 500 }
    );
  }
}
