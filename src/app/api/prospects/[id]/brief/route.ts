import { NextRequest, NextResponse } from 'next/server';
import { getRepository } from '@/lib/db/repository';
import type { AccountDossier, SignalEvent, Vertical } from '@/lib/db/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface StakeholderBriefAngle {
  role: string;
  priority: string;
  openingHook: string;
}

interface RoiLever {
  metric: string;
  driver: string;
  proofBasis: string;
}

export interface ExecutiveBriefPayload {
  briefId: string;
  generatedAt: string;
  generationMode: 'gemini-2.5-flash' | 'deterministic-v1';
  latencyMs: number;
  sellerContext: {
    sellerName: string;
    sellerOffering: string;
  };
  account: {
    id: string;
    canonicalName: string;
    domain: string | null;
    vertical: Vertical;
    location: string | null;
    windowStatus: string;
    confidencePct: number;
    windowOpenDate: string | null;
    windowCloseDate: string | null;
  };
  headline: string;
  executiveSummary: string;
  whyNowUrgency: string;
  citedTriggers: Array<{
    id: string;
    eventDate: string;
    signalType: string;
    title: string;
    sourceUrl: string;
  }>;
  stakeholderAngles: StakeholderBriefAngle[];
  discoveryQuestions: string[];
  roiLevers: RoiLever[];
  recommendedNextStep: string;
  markdown: string;
}

const VERTICAL_ROI_DEFAULTS: Record<Vertical, RoiLever[]> = {
  healthcare: [
    {
      metric: 'Time-to-Commercialization',
      driver: 'Eliminate post-clearance QA, QMS, and clinical data bottlenecks before launch.',
      proofBasis: 'Anchored to FDA clearance / Phase 2–3 trial milestone timelines.'
    },
    {
      metric: 'Audit & Regulatory Readiness',
      driver: 'Maintain 21 CFR Part 11 / GCP compliance across expanding operational sites.',
      proofBasis: 'Triggered by active FDA CDRH or ClinicalTrials.gov regulatory progression.'
    },
    {
      metric: 'Vendor Consolidation Efficiency',
      driver: 'Lock standardized tooling before multi-site scale compounds switching costs.',
      proofBasis: '180-day operational spend horizon following milestone approval.'
    }
  ],
  tech_infra: [
    {
      metric: 'Enterprise Deal Velocity',
      driver: 'Unblock security questionnaires and SOC 2 / ISO 27001 buyer procurement gates.',
      proofBasis: 'Observed via active Trust Center CNAME or DNS security/SSO stack.'
    },
    {
      metric: 'Engineering Cycle Compression',
      driver: 'Automate infrastructure, observability, or DevSecOps overhead during rollout.',
      proofBasis: 'Verified from active GitHub organization IaC/security/MCP repositories.'
    },
    {
      metric: 'Risk & Incident Reduction',
      driver: 'Close DMARC, identity, and production monitoring gaps ahead of enterprise scale.',
      proofBasis: 'Grounded in live DNS/TXT security posture and stack telemetry.'
    }
  ],
  public_infra: [
    {
      metric: 'Contract Mobilization Speed',
      driver: 'Accelerate subcontractor onboarding, compliance reporting, and project ramp.',
      proofBasis: 'Triggered directly by funded prime federal contract start date.'
    },
    {
      metric: 'Margin Protection on Fixed/Cost-Plus Scope',
      driver: 'Prevent schedule slippage and administrative overhead across multi-year delivery.',
      proofBasis: 'Grounded in USASpending award size and performance window.'
    },
    {
      metric: 'Compliance & Audit Defensibility',
      driver: 'Centralize documentation required by federal contracting officers.',
      proofBasis: 'Verified UEI entity record and awarding agency scope.'
    }
  ]
};

function buildMarkdown(brief: Omit<ExecutiveBriefPayload, 'markdown'>): string {
  const lines: string[] = [
    `# Executive Pre-Call Brief: ${brief.account.canonicalName}`,
    '',
    `> **Prepared for:** ${brief.sellerContext.sellerName} (${brief.sellerContext.sellerOffering})  `,
    `> **Vertical:** \`${brief.account.vertical}\` · **Window:** \`${brief.account.windowStatus.toUpperCase()}\` · **Confidence:** \`${brief.account.confidencePct}%\`  `,
    `> **Generated:** ${brief.generatedAt.slice(0, 10)} · **Engine:** \`${brief.generationMode}\``,
    '',
    `## ${brief.headline}`,
    '',
    brief.executiveSummary,
    '',
    '### Timing & Budget Urgency',
    brief.whyNowUrgency,
    '',
    '### Verified Public-Record Evidence',
    ...brief.citedTriggers.map(
      (t) => `- **${t.eventDate}** (\`${t.signalType}\`): [${t.title}](${t.sourceUrl})`
    ),
    '',
    '### Buying-Committee Angles',
    ...brief.stakeholderAngles.map(
      (s) => `- **${s.role}** — *Priority:* ${s.priority}. *Hook:* ${s.openingHook}`
    ),
    '',
    '### High-Leverage Discovery Questions',
    ...brief.discoveryQuestions.map((q, i) => `${i + 1}. ${q}`),
    '',
    '### Value & ROI Business Case',
    '| Value Lever | Operational Driver | Evidence Basis |',
    '| :--- | :--- | :--- |',
    ...brief.roiLevers.map((r) => `| **${r.metric}** | ${r.driver} | ${r.proofBasis} |`),
    '',
    '### Recommended Next Step',
    brief.recommendedNextStep,
    ''
  ];
  return lines.join('\n');
}

function synthesizeDeterministicBrief(
  dossier: AccountDossier,
  sellerName: string,
  sellerOffering: string,
  startedAt: number
): ExecutiveBriefPayload {
  const { company, signals, windows } = dossier;
  const primary = windows[0] ?? null;
  const citedSet = new Set(primary?.citedEventIds ?? []);
  const citedSignals: SignalEvent[] =
    citedSet.size > 0 ? signals.filter((s) => citedSet.has(s.id)).slice(0, 5) : signals.slice(0, 4);

  const latest = citedSignals[0] ?? signals[0];
  const roles = primary?.decisionMakerRoles.slice(0, 3) ?? [
    'VP of Operations',
    'Chief Financial Officer',
    'Head of Procurement'
  ];
  const location = [company.hqCity, company.hqState].filter(Boolean).join(', ') || null;

  const headline = latest
    ? `${company.canonicalName} entered an active procurement window following ${latest.title.slice(0, 95)}`
    : `${company.canonicalName} shows active operational expansion signals`;

  const executiveSummary = primary
    ? `${company.canonicalName} has ${citedSignals.length} verified public-record trigger(s) opening a ${primary.status} buying window (${Math.round(primary.confidenceScore * 100)}% confidence). ${primary.whyNow} Positioning ${sellerName} (${sellerOffering}) directly against this operational deadline converts cold outreach into a timely budget conversation.`
    : `${company.canonicalName} logged ${signals.length} recent verified public records indicating upcoming operational spend aligned with ${sellerOffering}.`;

  const whyNowUrgency = primary
    ? `Window opened on ${primary.windowOpenDate} and runs through ${primary.windowCloseDate}. Vendors selected during the first 60–90 days of this cycle capture the initial budget allocation before architecture and compliance processes harden.`
    : `Recent dated filings show an active rollout window where vendor shortlists are typically finalized within 90 days.`;

  const stakeholderAngles: StakeholderBriefAngle[] = roles.map((role, idx) => {
    const priorities = [
      'Deliver on-schedule operational execution without compliance delays',
      'Protect implementation budget and prove rapid payback against new milestones',
      'De-risk vendor onboarding, audit readiness, and technical integration'
    ];
    return {
      role,
      priority: priorities[idx % priorities.length],
      openingHook: latest
        ? `Reference their ${latest.eventDate} record (${latest.title.slice(0, 80)}) and ask how ${sellerOffering} can compress rollout risk.`
        : `Lead with peer benchmarks in ${company.vertical.replace('_', ' ')} for ${sellerOffering}.`
    };
  });

  const discoveryQuestions = [
    latest
      ? `Following "${latest.title.slice(0, 90)}" on ${latest.eventDate}, which operational workflows are under the tightest timeline pressure right now?`
      : `Which operational milestones over the next two quarters are driving new vendor evaluations?`,
    `Who owns sign-off between ${roles[0]} and Finance/Procurement for tooling supporting this rollout?`,
    `What is the cost of a 30-to-60-day delay if current manual processes or legacy vendors bottleneck this phase?`,
    `If ${sellerName} ran a scoped pilot aligned to your ${primary?.windowCloseDate ?? 'upcoming'} target date, what measurable outcome would justify expansion?`
  ];

  const base: Omit<ExecutiveBriefPayload, 'markdown'> = {
    briefId: `brf_${company.id.slice(-8)}_${Date.now().toString(36)}`,
    generatedAt: new Date().toISOString(),
    generationMode: 'deterministic-v1',
    latencyMs: Date.now() - startedAt,
    sellerContext: { sellerName, sellerOffering },
    account: {
      id: company.id,
      canonicalName: company.canonicalName,
      domain: company.domain,
      vertical: company.vertical,
      location,
      windowStatus: primary?.status ?? 'open',
      confidencePct: primary ? Math.round(primary.confidenceScore * 100) : 75,
      windowOpenDate: primary?.windowOpenDate ?? null,
      windowCloseDate: primary?.windowCloseDate ?? null
    },
    headline,
    executiveSummary,
    whyNowUrgency,
    citedTriggers: citedSignals.map((s) => ({
      id: s.id,
      eventDate: s.eventDate,
      signalType: s.signalType,
      title: s.title,
      sourceUrl: s.sourceUrl
    })),
    stakeholderAngles,
    discoveryQuestions,
    roiLevers: VERTICAL_ROI_DEFAULTS[company.vertical],
    recommendedNextStep: `Send a 4-sentence evidence-backed note to ${roles[0]} citing the ${latest?.eventDate ?? 'recent'} public record, and propose a 15-minute pre-rollout architecture review with ${sellerName}.`
  };

  return { ...base, markdown: buildMarkdown(base) };
}

async function synthesizeGeminiBrief(
  dossier: AccountDossier,
  sellerName: string,
  sellerOffering: string,
  startedAt: number
): Promise<ExecutiveBriefPayload | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'REPLACE_WITH_YOUR_KEY') return null;

  const model = process.env.GEMINI_AUDIT_MODEL?.trim() || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const primary = dossier.windows[0] ?? null;
  const citedSet = new Set(primary?.citedEventIds ?? []);
  const sourceSignals =
    citedSet.size > 0
      ? dossier.signals.filter((s) => citedSet.has(s.id)).slice(0, 6)
      : dossier.signals.slice(0, 5);

  const prompt = [
    'You are an enterprise B2B Solutions Architect preparing a 1-page Executive Pre-Call Business Case Brief.',
    'STRICT RULE: Never invent dates, contract dollar figures, or events not explicitly present in the Verified Signals JSON.',
    `Seller: ${sellerName} — Offering: ${sellerOffering}`,
    `Target Account: ${dossier.company.canonicalName} (Vertical: ${dossier.company.vertical}, Domain: ${dossier.company.domain ?? 'n/a'})`,
    `Buying Window: ${primary ? JSON.stringify(primary) : 'none'}`,
    `Verified Signals JSON: ${JSON.stringify(sourceSignals.map((s) => ({ id: s.id, date: s.eventDate, type: s.signalType, title: s.title, summary: s.summary })))}`,
    '',
    'Return ONLY valid JSON with exact keys:',
    '{"headline": string, "executiveSummary": string, "whyNowUrgency": string, "stakeholderAngles": [{"role": string, "priority": string, "openingHook": string}], "discoveryQuestions": string[] (4 items), "roiLevers": [{"metric": string, "driver": string, "proofBasis": string}] (3 items), "recommendedNextStep": string}'
  ].join('\n');

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(12_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.15,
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
    ) as Partial<ExecutiveBriefPayload>;
    if (!parsed.headline || !parsed.executiveSummary || !Array.isArray(parsed.discoveryQuestions)) {
      return null;
    }

    const location =
      [dossier.company.hqCity, dossier.company.hqState].filter(Boolean).join(', ') || null;
    const base: Omit<ExecutiveBriefPayload, 'markdown'> = {
      briefId: `brf_${dossier.company.id.slice(-8)}_${Date.now().toString(36)}`,
      generatedAt: new Date().toISOString(),
      generationMode: 'gemini-2.5-flash',
      latencyMs: Date.now() - startedAt,
      sellerContext: { sellerName, sellerOffering },
      account: {
        id: dossier.company.id,
        canonicalName: dossier.company.canonicalName,
        domain: dossier.company.domain,
        vertical: dossier.company.vertical,
        location,
        windowStatus: primary?.status ?? 'open',
        confidencePct: primary ? Math.round(primary.confidenceScore * 100) : 75,
        windowOpenDate: primary?.windowOpenDate ?? null,
        windowCloseDate: primary?.windowCloseDate ?? null
      },
      headline: String(parsed.headline).slice(0, 220),
      executiveSummary: String(parsed.executiveSummary).slice(0, 750),
      whyNowUrgency: String(parsed.whyNowUrgency ?? primary?.whyNow ?? '').slice(0, 500),
      // Always lock cited triggers directly to stored database records
      citedTriggers: sourceSignals.map((s) => ({
        id: s.id,
        eventDate: s.eventDate,
        signalType: s.signalType,
        title: s.title,
        sourceUrl: s.sourceUrl
      })),
      stakeholderAngles:
        Array.isArray(parsed.stakeholderAngles) && parsed.stakeholderAngles.length > 0
          ? parsed.stakeholderAngles.slice(0, 4)
          : [],
      discoveryQuestions: parsed.discoveryQuestions.map(String).slice(0, 5),
      roiLevers:
        Array.isArray(parsed.roiLevers) && parsed.roiLevers.length > 0
          ? parsed.roiLevers.slice(0, 3)
          : VERTICAL_ROI_DEFAULTS[dossier.company.vertical],
      recommendedNextStep: String(parsed.recommendedNextStep ?? '').slice(0, 350)
    };

    return { ...base, markdown: buildMarkdown(base) };
  } catch {
    return null;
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

    const repo = getRepository();
    const dossier = await repo.getAccountDossier(companyId);
    if (!dossier) {
      return NextResponse.json({ error: `Account '${companyId}' not found.` }, { status: 404 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      sellerName?: string;
      sellerOffering?: string;
    };

    const sellerName = body.sellerName?.trim() || 'Your Revenue Team';
    const sellerOffering =
      body.sellerOffering?.trim() || 'enterprise operational & compliance automation software';

    const geminiBrief = await synthesizeGeminiBrief(dossier, sellerName, sellerOffering, startedAt);
    const brief =
      geminiBrief ?? synthesizeDeterministicBrief(dossier, sellerName, sellerOffering, startedAt);

    return NextResponse.json({ brief });
  } catch (error) {
    console.error('[POST /api/prospects/[id]/brief] Error:', error);
    return NextResponse.json(
      { error: 'Failed to generate executive pre-call brief.' },
      { status: 500 }
    );
  }
}
