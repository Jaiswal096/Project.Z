'use client';

import { useState, type SubmitEvent } from 'react';
import { toast } from 'sonner';

interface WaitlistCardProps {
  sourcePage?: string;
  compact?: boolean;
}

export function WaitlistCard({ sourcePage = '/', compact = false }: WaitlistCardProps) {
  const [workEmail, setWorkEmail] = useState('');
  const [companyDomain, setCompanyDomain] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedState, setSubmittedState] = useState<'new' | 'already' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;

    const trimmedEmail = workEmail.trim();
    if (!trimmedEmail) {
      setErrorMsg('Please enter your work email.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const resp = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workEmail: trimmedEmail,
          companyDomain: companyDomain.trim() || undefined,
          sourcePage
        })
      });

      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        alreadyJoined?: boolean;
        error?: string;
      } | null;

      if (!resp.ok || !data?.ok) {
        const message = data?.error ?? 'Could not complete your request.';
        setErrorMsg(message);
        toast.error(message);
        return;
      }

      if (data.alreadyJoined) {
        setSubmittedState('already');
        toast.success('You are already on the Design Partner Pilot list.');
      } else {
        setSubmittedState('new');
        toast.success('Spot requested. Our team will reach out shortly.');
      }
    } catch {
      const fallbackErr = 'Network error. Please try again.';
      setErrorMsg(fallbackErr);
      toast.error(fallbackErr);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      id='design-partner-waitlist'
      className={`glass-panel rounded-2xl ${compact ? 'p-4 sm:p-5' : 'px-5 py-5 sm:px-6 sm:py-6'}`}
    >
      <div className='flex flex-col justify-between gap-4 lg:flex-row lg:items-center lg:gap-6'>
        <div className='min-w-0 shrink-0'>
          <h2 className='text-foreground text-base font-semibold tracking-tight sm:text-lg'>
            Join the 30-Day Design Partner Pilot
          </h2>
          <p className='text-muted-foreground mt-0.5 text-xs sm:text-sm'>
            5 spots open for founding B2B teams.
          </p>
        </div>

        <div className='w-full lg:max-w-xl'>
          {submittedState ? (
            <div className='border-signal-active/30 bg-signal-active-soft flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5'>
              <span className='text-signal-active font-mono text-xs font-medium'>
                {submittedState === 'already'
                  ? 'Already queued on the pilot list.'
                  : 'Request received — we will reach out within 24 hours.'}
              </span>
              <button
                type='button'
                onClick={() => {
                  setSubmittedState(null);
                  setWorkEmail('');
                  setCompanyDomain('');
                }}
                className='text-muted-foreground hover:text-foreground cursor-pointer font-mono text-[11px] underline underline-offset-4'
              >
                Reset
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className='flex flex-col gap-2 sm:flex-row sm:items-center'
            >
              <input
                type='email'
                required
                aria-label='Work Email'
                value={workEmail}
                onChange={(e) => setWorkEmail(e.target.value)}
                placeholder='Work Email'
                className='border-input bg-card/90 text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-primary/20 h-10 min-w-0 flex-1 rounded-xl border px-3 text-sm transition-colors outline-none focus:ring-2'
              />
              <input
                type='text'
                aria-label='Company Domain'
                value={companyDomain}
                onChange={(e) => setCompanyDomain(e.target.value)}
                placeholder='Company Domain'
                className='border-input bg-card/90 text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-primary/20 h-10 min-w-0 flex-1 rounded-xl border px-3 text-sm transition-colors outline-none focus:ring-2'
              />
              <button
                type='submit'
                disabled={submitting}
                className='bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-xl px-4 font-mono text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60'
              >
                {submitting ? 'Sending...' : 'Request Access'}
              </button>
            </form>
          )}

          {errorMsg && (
            <p className='text-destructive mt-1.5 text-xs font-medium' role='alert'>
              {errorMsg}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
