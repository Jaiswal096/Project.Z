import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy — SignalLedger',
  description:
    'How SignalLedger collects, processes, and protects website visitor telemetry, workspace account data, CRM CSV uploads, and public B2B operational filings.'
};

export default function PrivacyPolicyPage() {
  return (
    <div className='space-y-8 text-sm leading-relaxed'>
      <header className='space-y-3'>
        <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
          Legal · Privacy Notice
        </p>
        <h1 className='text-foreground font-serif text-3xl font-normal tracking-tight sm:text-4xl'>
          Privacy <span className='italic'>Policy</span>
        </h1>
        <p className='text-muted-foreground max-w-2xl text-sm'>
          This Privacy Policy describes how SignalLedger handles personal and workspace data for
          public website visitors, evaluation sandbox users, and enterprise workspace customers.
        </p>
      </header>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          1. Information We Collect
        </h2>
        <ul className='text-secondary-foreground list-disc space-y-2 pl-5'>
          <li>
            <strong className='text-foreground'>Website &amp; Instant Audit Inputs:</strong> When
            you visit our landing page or submit a company website URL in the 60-second live audit,
            we process the submitted public URL, transient request IP metadata for abuse rate
            limiting, and standard HTTP operational logs.
          </li>
          <li>
            <strong className='text-foreground'>Account &amp; Workspace Data:</strong> When you
            provision an account, we store your work email address, authentication session tokens,
            and workspace membership metadata.
          </li>
          <li>
            <strong className='text-foreground'>Workspace Watchers &amp; CRM Uploads:</strong> Any
            natural-language watcher rules, Slack/webhook destinations, and optional historical
            Closed-Won / Closed-Lost CRM CSV files you upload remain strictly scoped to your private
            workspace.
          </li>
        </ul>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          2. Public-Record B2B Data Sourcing
        </h2>
        <p className='text-secondary-foreground'>
          SignalLedger’s Signal Graph indexes corporate entity events strictly from publicly
          accessible regulatory, clinical, procurement, and technical disclosures, including{' '}
          <strong className='text-foreground'>openFDA</strong> device and enforcement databases,{' '}
          <strong className='text-foreground'>ClinicalTrials.gov</strong> study registries,{' '}
          <strong className='text-foreground'>USASpending.gov</strong> prime contract awards, and
          public corporate DNS / engineering repository disclosures. We do not scrape private
          consumer data or build household consumer profiles.
        </p>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          3. AI Processing Transparency
        </h2>
        <p className='text-secondary-foreground'>
          SignalLedger uses enterprise AI inference strictly to extract ideal customer profile
          attributes from public websites, compile plain-English watcher prompts into structured
          filter criteria, and assemble pre-call executive summaries from cited public records. Your
          uploaded CRM CSV files and private workspace rules are never used to train public
          foundation models.
        </p>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          4. Data Retention &amp; Deletion Timelines
        </h2>
        <ul className='text-secondary-foreground list-disc space-y-2 pl-5'>
          <li>
            <strong className='text-foreground'>Workspace Data:</strong> Account emails, watcher
            rules, and CRM CSV backtest records are retained for as long as your workspace remains
            active, or until deleted by you from the dashboard.
          </li>
          <li>
            <strong className='text-foreground'>Deletion Requests:</strong> Upon workspace
            termination or verified written request, customer-uploaded data and account identifiers
            are permanently purged from active databases within{' '}
            <strong className='text-foreground'>30 calendar days</strong>, with encrypted backups
            aging out automatically on their scheduled rotation cycle.
          </li>
          <li>
            <strong className='text-foreground'>Transient Audit Cache:</strong> Public company URL
            audit responses are cached in ephemeral memory for up to 15 minutes solely to protect
            throughput and latency.
          </li>
        </ul>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          5. Your Privacy Rights (GDPR, CCPA/CPRA &amp; PIPEDA)
        </h2>
        <p className='text-secondary-foreground'>
          Depending on your jurisdiction, including under the European Union / UK GDPR, the
          California Consumer Privacy Act (CCPA/CPRA), and Canada’s PIPEDA, you have the right to:
          (a) request access to and a portable export of your personal information; (b) request
          correction of inaccurate details; (c) request erasure of your account and workspace
          records; (d) object to or restrict certain processing; and (e) never face discriminatory
          treatment for exercising privacy rights. We do not sell personal information as defined
          under the CCPA.
        </p>
      </section>

      <section className='border-border/70 bg-background/70 rounded-xl border p-4'>
        <h2 className='text-foreground text-sm font-semibold tracking-tight'>
          6. Privacy Contact &amp; Related Governance
        </h2>
        <p className='text-muted-foreground mt-1 text-xs'>
          To exercise any access, portability, or deletion right, contact our privacy desk at{' '}
          <a href='mailto:privacy@signalledger.ai' className='text-foreground font-mono underline'>
            privacy@signalledger.ai
          </a>{' '}
          <span className='font-mono'>(privacy contact placeholder for SignalLedger)</span>. See
          also our{' '}
          <Link href='/legal/dpa' className='text-foreground underline'>
            Data Processing Agreement
          </Link>{' '}
          and{' '}
          <Link href='/security' className='text-foreground underline'>
            Security overview
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
