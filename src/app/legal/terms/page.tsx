import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Terms of Service — SignalLedger',
  description:
    'Terms of Service, Customer Data ownership, Acceptable Use Policy, and liability terms governing use of SignalLedger.'
};

export default function TermsOfServicePage() {
  return (
    <div className='space-y-8 text-sm leading-relaxed'>
      <header className='space-y-3'>
        <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
          Legal · Master Terms &amp; Acceptable Use
        </p>
        <h1 className='text-foreground font-serif text-3xl font-normal tracking-tight sm:text-4xl'>
          Terms of <span className='italic'>Service</span>
        </h1>
        <p className='text-muted-foreground max-w-2xl text-sm'>
          These Terms of Service govern access to and use of the SignalLedger web application,
          analytics workflows, APIs, and workspace services. By accessing or provisioning a
          workspace, you agree to be bound by these terms.
        </p>
      </header>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          1. Platform Intellectual Property &amp; Limited License
        </h2>
        <p className='text-secondary-foreground'>
          SignalLedger and its licensors retain all right, title, and interest in the platform
          software, user interface, entity resolution pipelines, calibrated scoring methodology, and
          curated Signal Graph. Subject to ongoing compliance with these Terms, SignalLedger grants
          you a limited, non-exclusive, non-transferable, revocable license to access and use the
          service for your internal B2B revenue intelligence operations.
        </p>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          2. Customer Data Ownership
        </h2>
        <p className='text-secondary-foreground'>
          You retain <strong className='text-foreground'>100% ownership and all IP rights</strong>{' '}
          over all proprietary data you submit to your workspace, including uploaded Closed-Won /
          Closed-Lost CRM CSV files, custom BYOS watcher definitions, webhook configurations, and
          internal notes (“Customer Data”). SignalLedger processes Customer Data solely to deliver
          backtests, alerts, and workspace functionality on your behalf.
        </p>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          3. Acceptable Use Policy
        </h2>
        <p className='text-secondary-foreground'>You agree not to use SignalLedger to:</p>
        <ul className='text-secondary-foreground list-disc space-y-1.5 pl-5'>
          <li>
            Conduct unlawful unsolicited commercial outreach or violate CAN-SPAM, GDPR, CASL, PECR,
            or comparable communications laws.
          </li>
          <li>
            Reverse engineer, decompile, scrape bulk graph endpoints systematically, or attempt to
            bypass tenant isolation, authentication, or IP rate limits.
          </li>
          <li>
            Probe private network ranges through webhook destinations, upload malicious payloads, or
            use public-record dossiers for credit underwriting, housing, employment eligibility, or
            FCRA-regulated determinations.
          </li>
        </ul>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          4. Informational Nature of Buying-Window Signals
        </h2>
        <p className='text-secondary-foreground'>
          Buying windows, confidence scores, discovery questions, and backtest lift calculations are
          provided strictly for informational commercial planning based on dated public records and
          historical statistical correlations. SignalLedger does not guarantee that any target
          organization holds active budget approval, procurement intent, or purchase authority, and
          provides the platform on an “as is” and “as available” basis.
        </p>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          5. Mutual Limitation of Liability
        </h2>
        <p className='text-secondary-foreground'>
          To the maximum extent permitted by applicable law, neither party shall be liable to the
          other for any indirect, incidental, special, consequential, or punitive damages, or for
          loss of profits, revenue, or goodwill. Except for payment obligations or willful breach of
          intellectual property or confidentiality terms, each party’s aggregate liability arising
          out of these Terms shall not exceed the greater of fees paid by Customer in the twelve
          (12) months preceding the claim or $100 USD for free or sandbox accounts.
        </p>
      </section>

      <section className='border-border/70 bg-background/70 rounded-xl border p-4 text-xs text-muted-foreground'>
        For enterprise licensing or legal notices, review our{' '}
        <Link href='/legal/dpa' className='text-foreground underline'>
          Data Processing Agreement
        </Link>{' '}
        and{' '}
        <Link href='/legal/privacy' className='text-foreground underline'>
          Privacy Policy
        </Link>
        .
      </section>
    </div>
  );
}
