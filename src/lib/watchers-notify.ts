import crypto from 'node:crypto';
import { formatSignalLabel } from '@/features/audit/types';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/watchers-notify.ts is strictly server-only.');
}

const DEFAULT_APP_URL =
  process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, '') ||
  'https://project-z-eight.vercel.app';

export function getPublicAppBaseUrl(): string {
  return DEFAULT_APP_URL.startsWith('http://localhost')
    ? 'https://project-z-eight.vercel.app'
    : DEFAULT_APP_URL;
}

export function extractPrimarySignalIdentifier(
  signalType: string,
  rawPayload: unknown,
  sourceUrl: string
): string {
  let parsed: Record<string, unknown> | null = null;
  if (typeof rawPayload === 'string' && rawPayload.trim()) {
    try {
      const obj = JSON.parse(rawPayload);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        parsed = obj as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  } else if (rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)) {
    parsed = rawPayload as Record<string, unknown>;
  }

  if (parsed) {
    if (Array.isArray(parsed.cfr_citations) && parsed.cfr_citations.length > 0) {
      return parsed.cfr_citations
        .slice(0, 2)
        .map((c) => String(c).trim())
        .filter(Boolean)
        .join('; ');
    }
    for (const key of ['nct_id', 'k_number', 'pma_number', 'recall_number', 'award_id']) {
      const v = parsed[key];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    if (typeof parsed.cms_case_number === 'string' && parsed.cms_case_number.trim()) {
      return `CMS ${parsed.cms_case_number.trim()}`;
    }
  }

  const nctMatch = sourceUrl.match(/\b(NCT\d{8})\b/i);
  if (nctMatch) return nctMatch[1].toUpperCase();
  const kMatch = sourceUrl.match(/\b(K\d{6}|DEN\d{6})\b/i);
  if (kMatch) return kMatch[1].toUpperCase();
  return signalType === 'fda_warning_letter' ? 'FDA Warning Letter' : 'Public Record';
}

export function isSlackWebhookUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return host === 'hooks.slack.com' || host.endsWith('.hooks.slack.com');
}

export function signWebhookPayload(rawBody: string, secret: string): string {
  const digest = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return `sha256=${digest}`;
}

export interface AlertMatchPayloadInput {
  watcherId: string;
  watcherName: string;
  workspaceId: string;
  company: {
    id: string;
    canonicalName: string;
    domain: string | null;
    hqCity: string | null;
    hqState: string | null;
  };
  window: {
    id: string;
    status: string;
    confidenceScore: number;
    windowOpenDate: string;
    windowCloseDate: string;
    whyNow: string;
  };
  latestSignal: {
    id: string;
    signalType: string;
    eventDate: string;
    title: string;
    sourceUrl: string;
    identifier: string;
  } | null;
  isTest?: boolean;
}

export function buildSlackBlockKitAlert(input: AlertMatchPayloadInput): Record<string, unknown> {
  const confPct = Math.round(input.window.confidenceScore * 100);
  const sigLabel = input.latestSignal
    ? formatSignalLabel(input.latestSignal.signalType)
    : 'Buying Signal';
  const eventDate = input.latestSignal?.eventDate?.slice(0, 10) || input.window.windowOpenDate;
  const identifier = input.latestSignal?.identifier || 'Verified Signal';
  const dossierUrl = `${getPublicAppBaseUrl()}/dashboard/prospects/${encodeURIComponent(input.company.id)}`;
  const headerText =
    `${input.isTest ? '[TEST] ' : ''}SignalLedger Alert · ${input.company.canonicalName}`.slice(
      0,
      145
    );

  return {
    text: `${headerText} (${confPct}% conf · ${sigLabel})`,
    blocks: [
      {
        type: 'header',
        text: { type: 'plain_text', text: headerText, emoji: false }
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Signal Type*\n${sigLabel}` },
          { type: 'mrkdwn', text: `*Confidence Score*\n${confPct}%` },
          { type: 'mrkdwn', text: `*Event Date*\n${eventDate}` },
          { type: 'mrkdwn', text: `*CFR / NCT ID*\n\`${identifier}\`` }
        ]
      },
      {
        type: 'section',
        text: { type: 'mrkdwn', text: `*Why Now*\n${input.window.whyNow.slice(0, 450)}` }
      },
      {
        type: 'actions',
        elements: [
          {
            type: 'button',
            text: { type: 'plain_text', text: 'Open Account Dossier' },
            url: dossierUrl,
            style: 'primary'
          }
        ]
      }
    ]
  };
}

export function buildWebhookAlertJson(input: AlertMatchPayloadInput): Record<string, unknown> {
  return {
    event: input.isTest ? 'buying_window.test' : 'buying_window.opened',
    watcher_id: input.watcherId,
    watcher_name: input.watcherName,
    workspace_id: input.workspaceId,
    company: {
      id: input.company.id,
      canonical_name: input.company.canonicalName,
      domain: input.company.domain,
      hq_city: input.company.hqCity,
      hq_state: input.company.hqState,
      dossier_url: `${getPublicAppBaseUrl()}/dashboard/prospects/${encodeURIComponent(input.company.id)}`
    },
    window: {
      id: input.window.id,
      status: input.window.status,
      confidence_score: input.window.confidenceScore,
      window_open_date: input.window.windowOpenDate,
      window_close_date: input.window.windowCloseDate,
      why_now: input.window.whyNow
    },
    recent_signals: input.latestSignal
      ? [
          {
            id: input.latestSignal.id,
            signal_type: input.latestSignal.signalType,
            event_date: input.latestSignal.eventDate,
            identifier: input.latestSignal.identifier,
            title: input.latestSignal.title,
            source_url: input.latestSignal.sourceUrl
          }
        ]
      : []
  };
}
