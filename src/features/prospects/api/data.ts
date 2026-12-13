import 'server-only';

import { fakeProspects } from '@/constants/mock-prospects';
import type {
  LiveAuditResult,
  ProspectByIdResponse,
  ProspectFilters,
  ProspectsResponse,
  SignalRecord
} from './types';

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.includes(':')
  ) {
    return true;
  }

  // Reject raw IPv4 addresses to avoid private/link-local SSRF targets.
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    return true;
  }

  return !lower.includes('.');
}

function normalizeCompanyInput(rawUrl: string): {
  parsedUrl: URL;
  normalizedDomain: string;
  displayUrl: string;
} {
  const trimmed = rawUrl.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsedUrl = new URL(withScheme);

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('Only http and https company URLs are supported.');
  }

  if (isBlockedHostname(parsedUrl.hostname)) {
    throw new Error('Enter a public company domain such as cardlewicktruck.com.');
  }

  const normalizedDomain = parsedUrl.hostname.replace(/^www\./i, '').toLowerCase();
  return {
    parsedUrl,
    normalizedDomain,
    displayUrl: `https://${normalizedDomain}`
  };
}

function hashDomain(domain: string): number {
  let hash = 0;
  for (let i = 0; i < domain.length; i += 1) {
    hash = (hash * 31 + domain.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function formatCompanyNameFromDomain(domain: string): string {
  const root = domain.split('.')[0] ?? domain;
  return root
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

async function fetchPublicSiteTitle(targetUrl: string): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1800);

  try {
    const response = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': 'RevenueIntel-WindowAudit/1.0 (+https://localhost)'
      }
    });

    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('text/html')) return null;

    const html = (await response.text()).slice(0, 32768);
    const titleMatch = /<title[^>]*>([^<]{1,140})<\/title>/i.exec(html);
    if (!titleMatch?.[1]) return null;

    return titleMatch[1].replace(/\s+/g, ' ').trim();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getProspects(filters: ProspectFilters): Promise<ProspectsResponse> {
  return fakeProspects.getAll(filters);
}

export async function getProspectById(id: number): Promise<ProspectByIdResponse> {
  return fakeProspects.getById(id);
}

export async function auditCompanyUrl(rawUrl: string): Promise<LiveAuditResult> {
  const { normalizedDomain, displayUrl } = normalizeCompanyInput(rawUrl);

  const existing = fakeProspects.findByDomain(normalizedDomain);
  if (existing) {
    return {
      normalizedDomain,
      displayUrl,
      companyName: existing.companyName,
      industry: existing.industry,
      headquarters: existing.headquarters,
      liveSiteTitle: null,
      liveFetchStatus: 'matched_registry',
      contactWindow: existing.contactWindow,
      signals: existing.signals,
      primaryStakeholder: existing.stakeholders[0],
      recommendedOpener: existing.recommendedOpener,
      linkedProspectId: existing.id
    };
  }

  const liveSiteTitle = await fetchPublicSiteTitle(displayUrl);
  const seed = hashDomain(normalizedDomain);

  const industries = [
    'Industrial automation & controls',
    'Commercial fleet & logistics',
    'Enterprise supply-chain software',
    'Precision contract manufacturing'
  ];
  const regions = [
    'Columbus, Ohio',
    'Austin, Texas',
    'Grand Rapids, Michigan',
    'Charlotte, North Carolina'
  ];

  const daysLeft = 110 + (seed % 115);
  const progressPercent = 24 + (seed % 32);
  const companyBase = formatCompanyNameFromDomain(normalizedDomain);
  const cleanTitle = liveSiteTitle?.split(/[|\-–—:]/)[0]?.trim();
  const companyName =
    cleanTitle && cleanTitle.length >= 3 && cleanTitle.length <= 42
      ? cleanTitle
      : `${companyBase} Inc.`;

  const signals: SignalRecord[] = [
    {
      id: `audit-${seed}-1`,
      date: '2026-12-04',
      displayDate: 'DEC 04, 2026',
      category: 'permit',
      source: 'Municipal Permit Feed (Preview)',
      title: 'Facility power & expansion sign-off',
      summary: `Public-record audit model links expansion permit cadence on ${normalizedDomain} with Q1 infrastructure onboarding.`,
      implication: 'Technical readiness window is active for operations and vendor tooling.'
    },
    {
      id: `audit-${seed}-2`,
      date: '2026-11-16',
      displayDate: 'NOV 16, 2026',
      category: 'hiring',
      source: 'Workforce Telemetry (Preview)',
      title: 'Operations & systems leadership hiring',
      summary: `Identified concurrent operations leadership and systems implementation roles aligned to ${normalizedDomain}.`,
      implication: 'New functional owner typically locks vendor stack in the first 90 days.'
    },
    {
      id: `audit-${seed}-3`,
      date: '2026-10-09',
      displayDate: 'OCT 09, 2026',
      category: 'loan',
      source: 'UCC & Capital Filings (Preview)',
      title: 'Equipment & expansion capital allocation',
      summary: 'Capital event precedes permit and equipment sequence by 38–55 days.',
      implication: 'Budget cycle is funded and open ahead of fiscal close.'
    }
  ];

  return {
    normalizedDomain,
    displayUrl,
    companyName,
    industry: industries[seed % industries.length],
    headquarters: regions[seed % regions.length],
    liveSiteTitle,
    liveFetchStatus: liveSiteTitle ? 'verified_live' : 'synthesized_from_domain',
    contactWindow: {
      status: daysLeft <= 165 ? 'reach_out_now' : 'window_opening',
      statusLabel: daysLeft <= 165 ? 'Reach out now' : 'Window opening',
      daysLeft,
      progressPercent,
      moneyMovedDate: 'OCT 09, 2026',
      bestWindowEndDate: 'JAN 14, 2027',
      windowClosesDate: 'JUN 18, 2027'
    },
    signals,
    primaryStakeholder: {
      name: 'VP of Operations',
      role: 'Primary Decision Maker',
      department: 'Operations',
      introPath: 'Direct signal-anchored brief · verified company domain',
      outreachHook: `Open with the recent expansion cadence and 90-day rollout window at ${companyName}.`
    },
    recommendedOpener: `Noticed ${companyName}'s Q4 expansion indicators and operations hiring velocity—most teams in that 90-day onboarding window prioritize instrumentation before volume ramps.`,
    linkedProspectId: null
  };
}
