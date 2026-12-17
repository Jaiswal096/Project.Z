import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalShell } from '@/components/legal/legal-shell';

export const metadata: Metadata = {
  title: 'Security & Trust — SignalLedger',
  description:
    'Multi-tenant isolation, TLS 1.3 and AES-256 encryption, zero AI training on customer CRM data, and SignalLedger responsible disclosure.'
};

const SECURITY_CONTROLS = [
  {
    badge: 'TENANT ISOLATION',
    title: 'Multi-Tenant Row Level Security (RLS)',
    body: 'Every workspace provisions a dedicated logical tenant boundary. Private BYOS watcher rules, CRM backtest deals, and workspace memberships are isolated through database-enforced Row Level Security policies so one organization can never query another tenant’s records.'
  },
  {
    badge: 'ENCRYPTION',
    title: 'TLS 1.3 in Transit & AES-256 at Rest',
    body: 'All client, API, and webhook connections require HTTPS with modern TLS 1.3 cipher suites. Persistent workspace tables, session credentials, and backups are encrypted at rest with AES-256.'
  },
  {
    badge: 'ZERO MODEL TRAINING',
    title: 'Private Customer Data Never Trains Public AI Models',
    body: 'Uploaded historical CRM CSV datasets and proprietary watcher rules are never used to train foundation models. AI inference operates statelessly on public company records and cited trigger snippets.'
  },
  {
    badge: 'APPLICATION HARDENING',
    title: 'Server-Only Credentials, SSRF Guards & HMAC Webhooks',
    body: 'Administrative keys remain strictly server-side, outbound URL audits and webhooks block loopback/private IP ranges and unauthorized redirects, webhook deliveries are signed with HMAC-SHA256, and strict response security headers protect every route.'
  }
];

export default function SecurityPage() {
  return (
    <LegalShell>
      <div className='space-y-8 text-sm leading-relaxed'>
        <header className='space-y-3'>
          <p className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
            Trust Center · Architecture &amp; Controls
          </p>
          <h1 className='text-foreground font-serif text-3xl font-normal tracking-tight sm:text-4xl'>
            Trust &amp; <span className='italic'>Data Protection</span>
          </h1>
          <p className='text-muted-foreground max-w-2xl text-sm'>
            SignalLedger pairs verifiable public-record intelligence with strict multi-tenant
            isolation so revenue teams can evaluate historical CRM lift without exposing sensitive
            pipeline data.
          </p>
        </header>

        <div className='grid gap-4 sm:grid-cols-2'>
          {SECURITY_CONTROLS.map((ctrl) => (
            <section key={ctrl.badge} className='glass-card rounded-xl p-5'>
              <span className='border-signal-active/30 bg-signal-active-soft text-signal-active inline-block rounded border px-2 py-0.5 font-mono text-[10px] font-medium'>
                {ctrl.badge}
              </span>
              <h2 className='text-foreground mt-3 text-base font-semibold tracking-tight'>
                {ctrl.title}
              </h2>
              <p className='text-muted-foreground mt-2 text-xs leading-relaxed'>{ctrl.body}</p>
            </section>
          ))}
        </div>

        <section className='space-y-2.5'>
          <h2 className='text-foreground text-base font-semibold tracking-tight'>
            Operational Safeguards &amp; Provenance
          </h2>
          <ul className='text-secondary-foreground list-disc space-y-1.5 pl-5'>
            <li>
              <strong className='text-foreground'>Citation-Locked Intelligence:</strong> Buying
              windows and executive briefs anchor to cryptographic content hashes and primary public
              URLs—eliminating opaque or fabricated claims.
            </li>
            <li>
              <strong className='text-foreground'>Abuse &amp; Quota Protection:</strong> Public
              audit routes enforce sliding-window IP rate limits and payload validation to preserve
              platform availability.
            </li>
            <li>
              <strong className='text-foreground'>
                Continuous Dependency &amp; Schema Review:
              </strong>{' '}
              Security headers (<code className='font-mono text-xs'>X-Frame-Options: DENY</code>,{' '}
              <code className='font-mono text-xs'>nosniff</code>, strict referrer and permissions
              policies) and access-control audits run continuously across deployments.
            </li>
          </ul>
        </section>

        <section className='border-border/70 bg-background/70 rounded-xl border p-4'>
          <h2 className='text-foreground text-sm font-semibold tracking-tight'>
            Responsible Disclosure &amp; Governance Docs
          </h2>
          <p className='text-muted-foreground mt-1 text-xs'>
            If you discover a potential security issue, please report it responsibly to{' '}
            <a
              href='mailto:security@signalledger.ai'
              className='text-foreground font-mono underline'
            >
              security@signalledger.ai
            </a>{' '}
            with reproduction steps. Review our{' '}
            <Link href='/legal/dpa' className='text-foreground underline'>
              DPA &amp; Sub-processors
            </Link>
            ,{' '}
            <Link href='/legal/privacy' className='text-foreground underline'>
              Privacy Policy
            </Link>
            , and{' '}
            <Link href='/legal/terms' className='text-foreground underline'>
              Terms of Service
            </Link>
            .
          </p>
        </section>
      </div>
    </LegalShell>
  );
}
