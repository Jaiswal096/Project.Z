import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Data Processing Agreement & Sub-processors — SignalLedger',
  description:
    'Customer Controller and Processor commitments, 30-day deletion, 72-hour breach notice, TOMs, and authorized SignalLedger sub-processors.'
};

const SUBPROCESSORS = [
  {
    name: 'Vercel Inc.',
    purpose: 'Application hosting & edge delivery',
    location: 'United States / Global Edge',
    safeguards: 'SOC 2 Type II, TLS 1.3 edge termination, DDoS mitigation'
  },
  {
    name: 'Supabase Inc.',
    purpose: 'Managed PostgreSQL database & authentication',
    location: 'United States',
    safeguards: 'SOC 2 Type II, AES-256 encryption at rest, Row Level Security'
  },
  {
    name: 'Google LLC (Gemini API)',
    purpose: 'AI text extraction & watcher compilation',
    location: 'United States',
    safeguards: 'Zero model training on customer inputs under paid API terms'
  }
];

export default function DpaPage() {
  return (
    <div className='space-y-8 text-sm leading-relaxed'>
      <header className='space-y-3'>
        <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
          Legal · GDPR / Enterprise Addendum
        </p>
        <h1 className='text-foreground font-serif text-3xl font-normal tracking-tight sm:text-4xl'>
          Data Processing Agreement &amp; <span className='italic'>Sub-processors</span>
        </h1>
        <p className='text-muted-foreground max-w-2xl text-sm'>
          This Data Processing Agreement (“DPA”) supplements our Terms of Service where Customer
          uploads CRM records or workspace Personal Data into SignalLedger.
        </p>
      </header>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          1. Roles &amp; Documented Instructions
        </h2>
        <p className='text-secondary-foreground'>
          With respect to Customer-uploaded CRM CSV datasets, watcher configurations, and account
          user identifiers (“Customer Personal Data”), Customer acts as{' '}
          <strong className='text-foreground'>Data Controller</strong> and SignalLedger acts solely
          as <strong className='text-foreground'>Data Processor</strong>. SignalLedger processes
          Customer Personal Data exclusively on documented instructions from Customer as required to
          deliver CRM backtesting, watcher evaluation, and alert dispatch—never for independent
          advertising, resale, or third-party data brokerage.
        </p>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          2. Retention, Return &amp; 30-Day Deletion
        </h2>
        <p className='text-secondary-foreground'>
          Upon expiration or written termination of Customer’s workspace, SignalLedger shall delete
          or make available for export all Customer Personal Data within{' '}
          <strong className='text-foreground'>30 calendar days</strong>, unless statutory record
          retention is explicitly required by applicable law.
        </p>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          3. 72-Hour Security Incident Notification
        </h2>
        <p className='text-secondary-foreground'>
          SignalLedger will notify Customer without undue delay, and in no event later than{' '}
          <strong className='text-foreground'>72 hours</strong> after confirming a security incident
          involving unauthorized disclosure, loss, or alteration of Customer Personal Data,
          providing known impact scope and active remediation measures.
        </p>
      </section>

      <section className='space-y-2.5'>
        <h2 className='text-foreground text-base font-semibold tracking-tight'>
          4. Technical &amp; Organizational Measures (TOMs)
        </h2>
        <ul className='text-secondary-foreground list-disc space-y-1.5 pl-5'>
          <li>
            Strict logical multi-tenant isolation enforced via database Row Level Security policies
            scoped to authenticated workspace membership.
          </li>
          <li>
            Encryption of all traffic in transit via HTTPS/TLS 1.3 and storage encryption at rest
            using AES-256.
          </li>
          <li>
            Cryptographic HMAC-SHA256 webhook signing, strict outbound SSRF filtering, and IP-based
            rate limiting on public endpoints.
          </li>
          <li>
            Strict server-side secret isolation ensuring private service credentials never reach
            browser bundles or client responses.
          </li>
        </ul>
      </section>

      <section className='space-y-3'>
        <div>
          <h2 className='text-foreground text-base font-semibold tracking-tight'>
            5. Authorized Sub-processors
          </h2>
          <p className='text-muted-foreground mt-1 text-xs'>
            SignalLedger engages only the vetted infrastructure and AI sub-processors listed below
            to operate the hosted platform.
          </p>
        </div>

        <div className='border-border overflow-x-auto rounded-xl border'>
          <table className='w-full border-collapse text-left text-xs'>
            <thead>
              <tr className='border-border bg-background/80 text-muted-foreground border-b font-mono text-[10px] uppercase'>
                <th className='px-4 py-3 font-medium'>Sub-processor</th>
                <th className='px-4 py-3 font-medium'>Processing Purpose</th>
                <th className='px-4 py-3 font-medium'>Location</th>
                <th className='px-4 py-3 font-medium'>Key Safeguards</th>
              </tr>
            </thead>
            <tbody className='divide-border/70 bg-card/60 divide-y'>
              {SUBPROCESSORS.map((sp) => (
                <tr key={sp.name}>
                  <td className='text-foreground px-4 py-3 font-semibold whitespace-nowrap'>
                    {sp.name}
                  </td>
                  <td className='text-secondary-foreground px-4 py-3'>{sp.purpose}</td>
                  <td className='text-muted-foreground px-4 py-3 font-mono whitespace-nowrap'>
                    {sp.location}
                  </td>
                  <td className='text-muted-foreground px-4 py-3'>{sp.safeguards}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className='border-border/70 bg-background/70 rounded-xl border p-4 text-xs text-muted-foreground'>
        For executed enterprise DPA countersignature or security questionnaires, contact{' '}
        <a href='mailto:privacy@signalledger.ai' className='text-foreground font-mono underline'>
          privacy@signalledger.ai
        </a>{' '}
        or visit our{' '}
        <Link href='/security' className='text-foreground underline'>
          Trust &amp; Data Protection overview
        </Link>
        .
      </section>
    </div>
  );
}
