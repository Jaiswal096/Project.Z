import { createHmac } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/repository';
import type { ProspectListItem, Vertical } from '@/lib/db/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_VERTICALS = new Set<Vertical>(['healthcare', 'tech_infra', 'public_infra']);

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

function validateOutboundUrl(raw: string, channel: 'slack' | 'webhook'): URL | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    if (isPrivateOrBlockedHost(parsed.hostname)) return null;
    if (channel === 'slack' && parsed.hostname !== 'hooks.slack.com') return null;
    return parsed;
  } catch {
    return null;
  }
}

function buildWebhookPayload(item: ProspectListItem, origin: string) {
  const { company, activeWindow, recentSignals } = item;
  const location = [company.hqCity, company.hqState].filter(Boolean).join(', ') || null;

  return {
    event: 'buying_window.opened',
    timestamp: Math.floor(Date.now() / 1000),
    account: {
      id: company.id,
      canonical_name: company.canonicalName,
      domain: company.domain,
      vertical: company.vertical,
      location,
      uei_or_ein: company.ueiOrEin,
      dossier_url: `${origin}/dashboard/prospects/${encodeURIComponent(company.id)}`
    },
    buying_window: {
      id: activeWindow.id,
      status: activeWindow.status,
      confidence_score: activeWindow.confidenceScore,
      window_open_date: activeWindow.windowOpenDate,
      window_close_date: activeWindow.windowCloseDate,
      why_now: activeWindow.whyNow,
      decision_maker_roles: activeWindow.decisionMakerRoles,
      cited_event_ids: activeWindow.citedEventIds
    },
    verified_signals: recentSignals.map((sig) => ({
      id: sig.id,
      event_date: sig.eventDate,
      signal_type: sig.signalType,
      title: sig.title,
      source_url: sig.sourceUrl
    }))
  };
}

function buildSlackBlockKit(payload: ReturnType<typeof buildWebhookPayload>) {
  const confPct = Math.round(payload.buying_window.confidence_score * 100);
  const roles =
    payload.buying_window.decision_maker_roles.slice(0, 3).join(', ') || 'VP of Operations';
  const evidence = payload.verified_signals
    .map(
      (s) => `• \`${s.event_date}\` *${s.signal_type}* — <${s.source_url}|${s.title.slice(0, 95)}>`
    )
    .join('\n');

  return {
    text: `[${confPct}%] Buying Window Open: ${payload.account.canonical_name}`,
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: `Buying Window Open: ${payload.account.canonical_name}`,
          emoji: false
        }
      },
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: `*Vertical:* \`${payload.account.vertical}\`  |  *Confidence:* \`${confPct}%\`  |  *Closes:* \`${payload.buying_window.window_close_date}\``
          }
        ]
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Why Now*\n${payload.buying_window.why_now}`
        }
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Verified Public Records*\n${evidence || 'No linked signals.'}`
        }
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Target Committee*\n${roles}` },
          {
            type: 'mrkdwn',
            text: `*Dossier & Audit Trace*\n<${payload.account.dossier_url}|Open Account Dossier>`
          }
        ]
      }
    ]
  };
}

function signWebhookBody(rawBody: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const rawVertical = sp.get('vertical')?.trim().toLowerCase();
    const vertical =
      rawVertical && VALID_VERTICALS.has(rawVertical as Vertical)
        ? (rawVertical as Vertical)
        : undefined;

    const repo = getRepository();
    const feed = await repo.listProspects({ vertical, status: 'open', page: 1, pageSize: 5 });
    const sampleItem = feed.items[0] ?? null;

    if (!sampleItem) {
      return NextResponse.json({ sample: null, availableAccounts: [] });
    }

    const origin = request.nextUrl.origin;
    const webhookPayload = buildWebhookPayload(sampleItem, origin);
    const rawJson = JSON.stringify(webhookPayload);
    const secret = process.env.WEBHOOK_SIGNING_SECRET?.trim() || 'local-dev-secret';

    return NextResponse.json({
      sample: {
        account: sampleItem,
        webhookPayload,
        slackPayload: buildSlackBlockKit(webhookPayload),
        signatureHeader: signWebhookBody(rawJson, secret)
      },
      availableAccounts: feed.items.map((item) => ({
        id: item.company.id,
        name: item.company.canonicalName,
        vertical: item.company.vertical,
        confidence: item.activeWindow.confidenceScore
      }))
    });
  } catch (error) {
    console.error('[GET /api/alerts] Error:', error);
    return NextResponse.json({ error: 'Failed to generate alert preview.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  try {
    const body = (await request.json().catch(() => null)) as {
      channel?: 'slack' | 'webhook';
      targetUrl?: string;
      companyId?: string;
      signingSecret?: string;
      dryRun?: boolean;
    } | null;

    if (!body || (body.channel !== 'slack' && body.channel !== 'webhook')) {
      return NextResponse.json(
        { error: 'Specify channel as "slack" or "webhook".' },
        { status: 400 }
      );
    }

    const repo = getRepository();
    let targetItem: ProspectListItem | null = null;

    if (body.companyId?.trim()) {
      const dossier = await repo.getAccountDossier(body.companyId.trim());
      if (dossier && dossier.windows[0]) {
        targetItem = {
          company: dossier.company,
          activeWindow: dossier.windows[0],
          signalCount: dossier.signals.length,
          latestEventDate: dossier.signals[0]?.eventDate ?? null,
          recentSignals: dossier.signals.slice(0, 3).map((s) => ({
            id: s.id,
            signalType: s.signalType,
            eventDate: s.eventDate,
            title: s.title,
            sourceUrl: s.sourceUrl
          }))
        };
      }
    }

    if (!targetItem) {
      const feed = await repo.listProspects({ status: 'open', page: 1, pageSize: 1 });
      targetItem = feed.items[0] ?? null;
    }

    if (!targetItem) {
      return NextResponse.json(
        { error: 'No open buying windows available in local.db to dispatch.' },
        { status: 404 }
      );
    }

    const origin = request.nextUrl.origin;
    const webhookPayload = buildWebhookPayload(targetItem, origin);
    const slackPayload = buildSlackBlockKit(webhookPayload);
    const secret =
      body.signingSecret?.trim() ||
      process.env.WEBHOOK_SIGNING_SECRET?.trim() ||
      'local-dev-secret';

    const rawWebhookJson = JSON.stringify(webhookPayload);
    const signature = signWebhookBody(rawWebhookJson, secret);
    const isDryRun = body.dryRun !== false && !body.targetUrl?.trim();

    if (isDryRun) {
      return NextResponse.json({
        dispatched: true,
        mode: 'dry_run',
        channel: body.channel,
        httpStatus: 200,
        latencyMs: Date.now() - startedAt,
        signature,
        payload: body.channel === 'slack' ? slackPayload : webhookPayload
      });
    }

    const parsedUrl = validateOutboundUrl(body.targetUrl ?? '', body.channel);
    if (!parsedUrl) {
      const hint =
        body.channel === 'slack'
          ? 'Slack URL must be an https://hooks.slack.com/services/... incoming webhook.'
          : 'Webhook URL must be a public https:// endpoint (localhost and private IPs are blocked).';
      return NextResponse.json({ error: hint }, { status: 400 });
    }

    const outboundBody = body.channel === 'slack' ? JSON.stringify(slackPayload) : rawWebhookJson;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (body.channel === 'webhook') {
      headers['X-SignalLedger-Event'] = 'buying_window.opened';
      headers['X-SignalLedger-Timestamp'] = String(webhookPayload.timestamp);
      headers['X-SignalLedger-Signature'] = signature;
    }

    const resp = await fetch(parsedUrl.toString(), {
      method: 'POST',
      headers,
      body: outboundBody,
      signal: AbortSignal.timeout(10_000)
    });

    return NextResponse.json({
      dispatched: resp.ok,
      mode: 'live',
      channel: body.channel,
      httpStatus: resp.status,
      latencyMs: Date.now() - startedAt,
      signature,
      payload: body.channel === 'slack' ? slackPayload : webhookPayload
    });
  } catch (error) {
    console.error('[POST /api/alerts] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Alert dispatch failed.' },
      { status: 500 }
    );
  }
}
