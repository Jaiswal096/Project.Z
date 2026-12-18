import { NextRequest, NextResponse } from 'next/server';
import type { Vertical, WindowStatus } from '@/lib/db/types';
import { getWatcherRepository, VALID_SIGNAL_TYPES, type WatcherRuleSpec } from '@/lib/db/watchers';
import { validateSafeWebhookUrl } from '@/lib/ssrf';
import { getActiveWorkspaceContext } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_VERTICAL_SET = new Set<Vertical>(['healthcare', 'tech_infra', 'public_infra']);
const VALID_STATUS_SET = new Set<WindowStatus>(['open', 'closing', 'closed']);
const VALID_SIGNAL_SET = new Set<string>(VALID_SIGNAL_TYPES);

const STATE_PATTERNS: Array<[RegExp, string]> = [
  [/\b(california|ca)\b/i, 'CA'],
  [/\b(massachusetts|ma)\b/i, 'MA'],
  [/\b(texas|tx)\b/i, 'TX'],
  [/\b(new york|ny)\b/i, 'NY'],
  [/\b(new jersey|nj)\b/i, 'NJ'],
  [/\b(virginia|va)\b/i, 'VA'],
  [/\b(maryland|md)\b/i, 'MD'],
  [/\b(illinois|il)\b/i, 'IL'],
  [/\b(florida|fl)\b/i, 'FL'],
  [/\b(washington|wa)\b/i, 'WA'],
  [/\b(pennsylvania|pa)\b/i, 'PA'],
  [/\b(north carolina|nc)\b/i, 'NC'],
  [/\b(minnesota|mn)\b/i, 'MN'],
  [/\b(colorado|co)\b/i, 'CO'],
  [/\b(georgia|ga)\b/i, 'GA']
];

function sanitizeSpec(raw: Partial<WatcherRuleSpec>, prompt: string): WatcherRuleSpec {
  const verticals = (Array.isArray(raw.verticals) ? raw.verticals : []).filter((v): v is Vertical =>
    VALID_VERTICAL_SET.has(v as Vertical)
  );
  const signalTypes = (Array.isArray(raw.signalTypes) ? raw.signalTypes : []).filter((s) =>
    VALID_SIGNAL_SET.has(String(s))
  );
  const statuses = (Array.isArray(raw.statuses) ? raw.statuses : []).filter(
    (s): s is WindowStatus => VALID_STATUS_SET.has(s as WindowStatus)
  );
  const minConf =
    typeof raw.minConfidence === 'number' && Number.isFinite(raw.minConfidence)
      ? Math.min(0.99, Math.max(0, Number(raw.minConfidence.toFixed(2))))
      : 0.7;
  const minSig =
    typeof raw.minSignalCount === 'number' && Number.isFinite(raw.minSignalCount)
      ? Math.min(10, Math.max(1, Math.round(raw.minSignalCount)))
      : 1;
  const maxDays =
    typeof raw.maxDaysSinceLatestSignal === 'number' &&
    Number.isFinite(raw.maxDaysSinceLatestSignal)
      ? Math.min(365, Math.max(7, Math.round(raw.maxDaysSinceLatestSignal)))
      : 180;
  const states = (Array.isArray(raw.states) ? raw.states : [])
    .map((s) => String(s).trim().toUpperCase())
    .filter((s) => /^[A-Z]{2}$/.test(s))
    .slice(0, 10);
  const keywords = (Array.isArray(raw.keywords) ? raw.keywords : [])
    .map((k) => String(k).trim())
    .filter((k) => k.length >= 2 && k.length <= 40)
    .slice(0, 8);

  return {
    verticals: verticals.length > 0 ? verticals : ['healthcare'],
    signalTypes,
    statuses: statuses.length > 0 ? statuses : ['open', 'closing'],
    minConfidence: minConf,
    minSignalCount: minSig,
    maxDaysSinceLatestSignal: maxDays,
    states,
    keywords,
    explanation:
      typeof raw.explanation === 'string' && raw.explanation.trim().length > 5
        ? raw.explanation.trim().slice(0, 260)
        : `Monitors ${verticals.length ? verticals.join(', ') : 'all'} accounts matching "${prompt.slice(0, 80)}".`
  };
}

function compileRuleDeterministic(prompt: string): {
  suggestedName: string;
  spec: WatcherRuleSpec;
} {
  const lower = prompt.toLowerCase();
  const verticals: Vertical[] = [];
  const signalTypes: string[] = [];

  if (
    /\b(health|medtech|medical|biotech|pharma|fda|510k|510\(k\)|de novo|clinical|trial|hospital|recall|cgmp|warning|medwatch|displacement)\b/i.test(
      lower
    )
  ) {
    verticals.push('healthcare');
  }
  if (
    /\b(tech|saas|cloud|cyber|security|soc ?2|trust center|dns|github|terraform|kubernetes|ai|mcp|devops)\b/i.test(
      lower
    )
  ) {
    verticals.push('tech_infra');
  }
  if (
    /\b(federal|contract|award|dod|defense|construction|infra|infrastructure|contractor|usaspending|gov|renewal|recompete|re-compete|expiration|expiring|option year)\b/i.test(
      lower
    )
  ) {
    verticals.push('public_infra');
  }

  if (/\b(pma|premarket)\b/i.test(lower)) signalTypes.push('fda_pma_approval');
  if (/510\(?k\)?/i.test(lower)) signalTypes.push('fda_510k_clearance');
  if (/de\s*novo/i.test(lower)) signalTypes.push('fda_de_novo_grant');
  if (/phase\s*3/i.test(lower)) signalTypes.push('clinical_trial_phase3');
  if (/phase\s*2/i.test(lower)) signalTypes.push('clinical_trial_phase2');
  if (/\brecall\b/i.test(lower)) signalTypes.push('fda_recall_displacement');
  if (/\b(cgmp|enforcement)\b/i.test(lower)) signalTypes.push('fda_cgmp_enforcement_displacement');
  if (/\bwarning\s*letter\b/i.test(lower)) signalTypes.push('fda_warning_letter');
  if (/\b(medwatch|safety\s*warning)\b/i.test(lower))
    signalTypes.push('fda_warning_letter_displacement');
  if (/\b(expir(?:ing|ation)|re-?compete)\b/i.test(lower))
    signalTypes.push('federal_contract_expiration_trap');
  if (/\b(renewal|option\s*year|anniversary|12-?month|24-?month|36-?month)\b/i.test(lower))
    signalTypes.push('federal_contract_renewal_trap');
  if (
    /\b(federal|contract|award|dod|prime)\b/i.test(lower) &&
    !signalTypes.includes('federal_contract_expiration_trap') &&
    !signalTypes.includes('federal_contract_renewal_trap')
  )
    signalTypes.push('federal_contract_award');
  if (/trust\s*center|soc\s*2|vanta|drata/i.test(lower)) signalTypes.push('trust_center_live');
  if (/\b(dns|sso|okta|dmarc)\b/i.test(lower)) signalTypes.push('dns_security_identity_stack');
  if (/\b(terraform|kubernetes|helm|iac)\b/i.test(lower)) signalTypes.push('github_iac_adoption');
  if (/\b(mcp|llm|agent)\b/i.test(lower)) signalTypes.push('github_ai_agent_infra');

  // Extract confidence percentage (e.g. "85%", "0.85")
  let minConfidence = 0.7;
  const pctMatch = lower.match(/(\d{2})\s*%/);
  if (pctMatch) {
    minConfidence = Math.min(0.99, Math.max(0.4, Number(pctMatch[1]) / 100));
  }

  // Extract minimum signal count (e.g., "2+ signals", "at least 2 records")
  let minSignalCount = 1;
  const countMatch = lower.match(
    /(?:at least|>=?|min(?:imum)?)\s*(\d)\s*(?:signals?|records?|events?)|(\d)\+\s*(?:signals?|records?)/i
  );
  if (countMatch) {
    minSignalCount = Math.min(5, Math.max(1, Number(countMatch[1] ?? countMatch[2])));
  }

  // Extract lookback window in days (e.g., "last 60 days", "past 30 days")
  let maxDaysSinceLatestSignal = 180;
  const daysMatch = lower.match(/(?:last|past|within)\s+(\d{1,3})\s+days?/i);
  if (daysMatch) {
    maxDaysSinceLatestSignal = Math.min(365, Math.max(7, Number(daysMatch[1])));
  }

  const states: string[] = [];
  for (const [rx, code] of STATE_PATTERNS) {
    if (rx.test(prompt) && !states.includes(code)) states.push(code);
  }

  const statuses: WindowStatus[] = /\bclosing\b/i.test(lower)
    ? ['closing']
    : /\bclosed\b/i.test(lower)
      ? ['closed']
      : ['open', 'closing'];

  const domainKeywords: string[] = [];
  for (const kw of [
    'oncology',
    'surgical',
    'diagnostic',
    'robotic',
    'defense',
    'cyber',
    'cloud',
    'vanta',
    'drata',
    'okta',
    'kubernetes',
    'terraform',
    'ai',
    'imaging',
    'cardiac'
  ]) {
    if (lower.includes(kw)) domainKeywords.push(kw);
  }

  const spec = sanitizeSpec(
    {
      verticals: verticals.length > 0 ? verticals : ['healthcare', 'tech_infra', 'public_infra'],
      signalTypes,
      statuses,
      minConfidence,
      minSignalCount,
      maxDaysSinceLatestSignal,
      states,
      keywords: domainKeywords,
      explanation: `Deterministic AST: watches ${verticals.length ? verticals.join(' + ') : 'all verticals'}${
        signalTypes.length ? ` on ${signalTypes.join(', ')}` : ''
      } with >= ${Math.round(minConfidence * 100)}% confidence${
        states.length ? ` in ${states.join(', ')}` : ''
      }.`
    },
    prompt
  );

  const suggestedName =
    prompt.trim().length <= 54 ? prompt.trim() : `${prompt.trim().slice(0, 51)}...`;

  return { suggestedName, spec };
}

async function compileRuleWithGemini(
  prompt: string
): Promise<{ suggestedName: string; spec: WatcherRuleSpec } | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'REPLACE_WITH_YOUR_KEY') return null;

  const model = process.env.GEMINI_AUDIT_MODEL?.trim() || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemPrompt = [
    'Compile a user plain-English B2B buying-signal watcher prompt into a strict JSON AST.',
    'Allowed verticals: "healthcare", "tech_infra", "public_infra".',
    `Allowed signalTypes: ${VALID_SIGNAL_TYPES.join(', ')}.`,
    'Allowed statuses: "open", "closing", "closed".',
    'Return ONLY JSON with exact keys:',
    '{"suggestedName": string (max 60 chars), "verticals": string[], "signalTypes": string[], "statuses": string[], "minConfidence": number (0-1), "minSignalCount": integer (1-5), "maxDaysSinceLatestSignal": integer (7-365), "states": string[] (2-letter US codes only, empty if unspecified), "keywords": string[] (0-5 specific domain terms only if explicitly mentioned; leave empty if signalTypes already captures the intent), "explanation": string (1 crisp sentence)}.',
    '',
    `User Prompt: ${prompt}`
  ].join('\n');

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: systemPrompt }] }],
        generationConfig: {
          temperature: 0.0,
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

    const parsed = JSON.parse(rawText.replace(/^```(?:json)?\s*|\s*```$/g, '').trim()) as Partial<
      WatcherRuleSpec & { suggestedName?: string }
    >;

    const spec = sanitizeSpec(parsed, prompt);
    const suggestedName =
      typeof parsed.suggestedName === 'string' && parsed.suggestedName.trim().length > 2
        ? parsed.suggestedName.trim().slice(0, 70)
        : prompt.trim().slice(0, 54);

    return { suggestedName, spec };
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const ctx = await getActiveWorkspaceContext();
    if (!ctx) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const repo = getWatcherRepository();
    const rules = await repo.listRules(ctx.workspaceId);
    return NextResponse.json({ rules });
  } catch (error) {
    console.error('[GET /api/watchers] Error:', error);
    return NextResponse.json({ error: 'Failed to load watcher rules.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as {
      action?: 'compile' | 'create';
      prompt?: string;
      name?: string;
      spec?: Partial<WatcherRuleSpec>;
      deliveryChannel?: 'none' | 'slack' | 'webhook';
      deliveryTarget?: string;
    } | null;

    if (!body || typeof body.prompt !== 'string' || body.prompt.trim().length < 5) {
      return NextResponse.json(
        { error: 'Provide a plain-English watcher prompt (at least 5 characters).' },
        { status: 400 }
      );
    }

    const prompt = body.prompt.trim();
    const action = body.action ?? 'compile';

    const ctx = await getActiveWorkspaceContext({
      verifyUserForMutation: action === 'create'
    });
    if (!ctx) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const repo = getWatcherRepository();

    if (action === 'compile') {
      const geminiCompiled = await compileRuleWithGemini(prompt);
      const compiled = geminiCompiled ?? compileRuleDeterministic(prompt);
      const evaluation = await repo.evaluateRuleSpec(compiled.spec, 12);

      return NextResponse.json({
        compilerMode: geminiCompiled ? 'signalledger-ai' : 'structured-rules',
        suggestedName: compiled.suggestedName,
        spec: compiled.spec,
        evaluation
      });
    }

    if (ctx.mode === 'demo_sandbox' && process.env.DEMO_SHOWCASE_MODE !== 'true') {
      return NextResponse.json(
        {
          error:
            'Demo Sandbox is read-only for saving rules. Create a free workspace to persist custom watchers.'
        },
        { status: 403 }
      );
    }

    // Create & persist watcher
    const finalSpec = body.spec
      ? sanitizeSpec(body.spec, prompt)
      : ((await compileRuleWithGemini(prompt)) ?? compileRuleDeterministic(prompt)).spec;

    const finalName = body.name?.trim() || prompt.slice(0, 60);
    const channel =
      body.deliveryChannel === 'slack' || body.deliveryChannel === 'webhook'
        ? body.deliveryChannel
        : 'none';
    const rawTarget = body.deliveryTarget?.trim() || null;

    if (channel !== 'none') {
      if (!rawTarget) {
        return NextResponse.json(
          { error: 'Provide an HTTPS webhook URL when Slack or Webhook routing is selected.' },
          { status: 400 }
        );
      }
      const checked = await validateSafeWebhookUrl(rawTarget);
      if (!checked.ok) {
        return NextResponse.json({ error: checked.error }, { status: 400 });
      }
    }

    const created = await repo.createRule({
      workspaceId: ctx.workspaceId,
      name: finalName,
      naturalLanguagePrompt: prompt,
      compiledSpec: finalSpec,
      deliveryChannel: channel,
      deliveryTarget: channel === 'none' ? null : rawTarget
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('[POST /api/watchers] Error:', error);
    return NextResponse.json({ error: 'Failed to compile or save watcher rule.' }, { status: 500 });
  }
}
