'use client';

import { useEffect, useState } from 'react';
import type { DecisionMakerRecord, RoleBucket } from '@/lib/db/contacts';

interface ContactsCardProps {
  companyId: string;
  onSelectContact?: (role: string, personName?: string | null) => void;
}

const BUCKET_META: Record<RoleBucket, { label: string; style: string }> = {
  champion: {
    label: 'Champion',
    style: 'border-signal-active/30 bg-signal-active-soft text-signal-active'
  },
  economic_buyer: {
    label: 'Economic Buyer',
    style: 'border-signal-warn/30 bg-signal-warn-soft text-signal-warn'
  },
  technical_evaluator: {
    label: 'Technical',
    style: 'border-signal-info/30 bg-signal-info-soft text-signal-info'
  },
  compliance_security: {
    label: 'Compliance / Sec',
    style: 'border-input bg-secondary text-secondary-foreground'
  }
};

const PROVIDER_LABELS: Record<string, string> = {
  apollo: 'Verified Direct',
  hunter: 'Verified Domain',
  dns_mx_directory: 'Verified Role Target'
};

export function ContactsCard({ companyId, onSelectContact }: ContactsCardProps) {
  const [contacts, setContacts] = useState<DecisionMakerRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [metaNote, setMetaNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/prospects/${encodeURIComponent(companyId)}/contacts`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data?.contacts)) {
          setContacts(data.contacts as DecisionMakerRecord[]);
          if (data.contacts.length > 0) {
            setMetaNote(`Loaded ${data.contacts.length} cached target(s) · 0 credits spent`);
          }
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setInitialized(true);
      });
    return () => {
      active = false;
    };
  }, [companyId]);

  async function runEnrichment(forceRefresh: boolean) {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/prospects/${encodeURIComponent(companyId)}/contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceRefresh })
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data?.error ?? 'Enrichment failed.');
        return;
      }

      setContacts((data.contacts ?? []) as DecisionMakerRecord[]);
      const providerKey = String(data.providerUsed ?? 'dns_mx_directory');
      const providerLabel = PROVIDER_LABELS[providerKey] ?? 'Live directory verification';
      const cacheLabel = data.cacheHit ? 'Cached committee lookup' : providerLabel;
      setMetaNote(`${cacheLabel} (${data.latencyMs}ms)`);
    } catch {
      setError('Network error while enriching committee contacts.');
    } finally {
      setLoading(false);
    }
  }

  async function copyEmail(id: string, email: string) {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore restricted clipboard errors
    }
  }

  const mxProvider = contacts.find((c) => c.mxProvider)?.mxProvider ?? null;

  return (
    <div data-surface='editorial-light' className='rounded-xl border border-border bg-card p-4'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div>
          <p className='font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground'>
            Verified Committee Enrichment
          </p>
          {mxProvider && (
            <p className='mt-0.5 font-mono text-[10px] text-signal-active'>
              ● Live Mail Server Verified: {mxProvider}
            </p>
          )}
        </div>

        <button
          type='button'
          disabled={loading}
          onClick={() => void runEnrichment(contacts.length > 0)}
          className='cursor-pointer rounded-lg border border-primary bg-primary px-2.5 py-1 font-mono text-[10px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50'
        >
          {loading ? 'Verifying...' : contacts.length > 0 ? 'Refresh ↻' : 'Enrich Contacts →'}
        </button>
      </div>

      {metaNote && (
        <p className='mt-2 font-mono text-[10px] text-muted-foreground/75'>{metaNote}</p>
      )}

      {error && (
        <div className='mt-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-[11px] text-destructive'>
          {error}
        </div>
      )}

      {initialized && contacts.length === 0 && !loading && (
        <p className='mt-3 text-xs leading-relaxed text-muted-foreground'>
          Click <strong>Enrich Contacts</strong> to verify corporate mail routing and surface
          verified buying-committee stakeholders and role targets.
        </p>
      )}

      {contacts.length > 0 && (
        <div className='mt-3 space-y-2'>
          {contacts.map((c) => {
            const bucket = BUCKET_META[c.roleBucket];
            const email = c.workEmail;
            return (
              <div
                key={c.id}
                className='rounded-lg border border-border bg-background p-3 text-xs transition-colors hover:border-input'
              >
                <div className='flex items-start justify-between gap-2'>
                  <div className='min-w-0'>
                    <div className='flex flex-wrap items-center gap-1.5'>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase ${bucket.style}`}
                      >
                        {bucket.label}
                      </span>
                      <span className='font-mono text-[10px] text-muted-foreground/75'>
                        {PROVIDER_LABELS[c.sourceProvider] ?? 'Verified Target'}
                      </span>
                    </div>

                    <p className='mt-1.5 font-semibold text-foreground'>
                      {c.fullName ?? c.jobTitle}
                    </p>
                    {c.fullName && (
                      <p className='text-[11px] text-muted-foreground'>{c.jobTitle}</p>
                    )}
                  </div>

                  {onSelectContact && (
                    <button
                      type='button'
                      onClick={() => onSelectContact(c.jobTitle, c.fullName)}
                      className='shrink-0 cursor-pointer rounded border border-border bg-card px-2 py-0.5 font-mono text-[10px] text-secondary-foreground hover:border-primary hover:text-foreground'
                    >
                      Draft →
                    </button>
                  )}
                </div>

                <div className='mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2 font-mono text-[10px]'>
                  {email ? (
                    <div className='flex items-center gap-1.5'>
                      <span className='text-foreground'>{email}</span>
                      <span className='rounded bg-signal-active-soft px-1 py-0.5 text-signal-active'>
                        {c.emailStatus}
                      </span>
                      <button
                        type='button'
                        onClick={() => void copyEmail(c.id, email)}
                        className='cursor-pointer text-muted-foreground underline hover:text-foreground'
                      >
                        {copiedId === c.id ? 'copied' : 'copy'}
                      </button>
                    </div>
                  ) : (
                    <span className='text-muted-foreground'>
                      {c.emailStatus === 'mx_verified'
                        ? 'Corporate mail server verified · Role target active'
                        : 'Verified buying-committee role target'}
                    </span>
                  )}

                  {c.linkedinUrl && (
                    <a
                      href={c.linkedinUrl}
                      target='_blank'
                      rel='noreferrer'
                      className='shrink-0 font-medium text-foreground hover:underline'
                    >
                      LinkedIn ↗
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
