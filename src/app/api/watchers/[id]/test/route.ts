import { NextRequest, NextResponse } from 'next/server';
import { getWatcherRepository } from '@/lib/db/watchers';
import { safeOutboundFetch, validateSafeWebhookUrl } from '@/lib/ssrf';
import { getActiveWorkspaceContext } from '@/lib/supabase/server';
import {
  buildSlackBlockKitAlert,
  buildWebhookAlertJson,
  extractPrimarySignalIdentifier,
  isSlackWebhookUrl,
  signWebhookPayload
} from '@/lib/watchers-notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await getActiveWorkspaceContext({ verifyUserForMutation: true });
    if (!ctx) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await context.params;
    const repo = getWatcherRepository();
    const rule = await repo.getRule(id, ctx.workspaceId);
    if (!rule) {
      return NextResponse.json({ error: 'Watcher rule not found.' }, { status: 404 });
    }

    const body = (await request.json().catch(() => null)) as {
      deliveryTarget?: string;
    } | null;

    const candidateUrl = body?.deliveryTarget?.trim() || rule.deliveryTarget?.trim() || '';
    if (!candidateUrl) {
      return NextResponse.json(
        { error: 'Configure an HTTPS Slack or Webhook URL before sending a test alert.' },
        { status: 400 }
      );
    }

    const checked = await validateSafeWebhookUrl(candidateUrl);
    if (!checked.ok) {
      return NextResponse.json({ error: checked.error }, { status: 400 });
    }

    const evaluation = await repo.evaluateRuleSpec(rule.compiledSpec, 1);
    const topMatch = evaluation.matches[0];

    const payloadInput = topMatch
      ? {
          watcherId: rule.id,
          watcherName: rule.name,
          workspaceId: ctx.workspaceId,
          company: {
            id: topMatch.company.id,
            canonicalName: topMatch.company.canonicalName,
            domain: topMatch.company.domain,
            hqCity: topMatch.company.hqCity,
            hqState: topMatch.company.hqState
          },
          window: {
            id: topMatch.activeWindow.id,
            status: topMatch.activeWindow.status,
            confidenceScore: topMatch.activeWindow.confidenceScore,
            windowOpenDate: topMatch.activeWindow.windowOpenDate,
            windowCloseDate: topMatch.activeWindow.windowCloseDate,
            whyNow: topMatch.activeWindow.whyNow
          },
          latestSignal: topMatch.recentSignals[0]
            ? {
                id: topMatch.recentSignals[0].id,
                signalType: topMatch.recentSignals[0].signalType,
                eventDate: topMatch.recentSignals[0].eventDate,
                title: topMatch.recentSignals[0].title,
                sourceUrl: topMatch.recentSignals[0].sourceUrl,
                identifier:
                  topMatch.recentSignals[0].warningMetadata?.cfrCitations?.[0] ??
                  extractPrimarySignalIdentifier(
                    topMatch.recentSignals[0].signalType,
                    null,
                    topMatch.recentSignals[0].sourceUrl
                  )
              }
            : null,
          isTest: true
        }
      : {
          watcherId: rule.id,
          watcherName: rule.name,
          workspaceId: ctx.workspaceId,
          company: {
            id: 'demo-preview',
            canonicalName: 'Sample MedTech Account',
            domain: 'medtech-sample.com',
            hqCity: 'Boston',
            hqState: 'MA'
          },
          window: {
            id: 'win_test_preview',
            status: 'open',
            confidenceScore: 0.95,
            windowOpenDate: new Date().toISOString().slice(0, 10),
            windowCloseDate: new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10),
            whyNow:
              'Test verification alert from SignalLedger Watchers Studio confirming end-to-end delivery.'
          },
          latestSignal: {
            id: 'sig_test_preview',
            signalType: 'fda_warning_letter',
            eventDate: new Date().toISOString().slice(0, 10),
            title: 'FDA Warning Letter Remediation Window (Test Ping)',
            sourceUrl: 'https://www.fda.gov/',
            identifier: '21 CFR 820.30'
          },
          isTest: true
        };

    const isSlack = isSlackWebhookUrl(checked.url) || rule.deliveryChannel === 'slack';
    const rawJson = JSON.stringify(
      isSlack ? buildSlackBlockKitAlert(payloadInput) : buildWebhookAlertJson(payloadInput)
    );

    const secret = process.env.WEBHOOK_SIGNING_SECRET?.trim() || 'signalledger-test-webhook-secret';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(isSlack
        ? {}
        : {
            'X-SignalLedger-Event': 'buying_window.test',
            'X-SignalLedger-Signature': signWebhookPayload(rawJson, secret)
          })
    };

    const resp = await safeOutboundFetch(checked.url, {
      allowedProtocols: ['https:'],
      maxRedirects: 0,
      init: {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers,
        body: rawJson
      }
    });

    if (!resp) {
      return NextResponse.json(
        { error: 'Delivery blocked or destination timed out.' },
        { status: 502 }
      );
    }

    if (!resp.ok) {
      return NextResponse.json(
        {
          error: `Webhook endpoint rejected test payload (HTTP ${resp.status}).`,
          statusCode: resp.status
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      statusCode: resp.status,
      channel: isSlack ? 'slack' : 'webhook',
      matchedCompany: payloadInput.company.canonicalName
    });
  } catch (error) {
    console.error('[POST /api/watchers/[id]/test] Error:', error);
    return NextResponse.json({ error: 'Failed to send test watcher alert.' }, { status: 500 });
  }
}
