'use client';

import { useState, type SubmitEvent } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import { useThemePreferences } from '@/components/theme-preferences-provider';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';

type FeedbackCategory = 'general' | 'feature' | 'data_quality' | 'bug';

const CATEGORIES: Array<{ id: FeedbackCategory; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'data_quality', label: 'Signal Data Quality' },
  { id: 'feature', label: 'Feature Request' },
  { id: 'bug', label: 'Bug Report' }
];

export function FeedbackDialogButton() {
  const pathname = usePathname();
  const { isAuthenticated } = useThemePreferences();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<FeedbackCategory>('general');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;

    const trimmed = message.trim();
    if (trimmed.length < 3) {
      setErrorMsg('Please enter at least 3 characters.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const resp = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          message: trimmed,
          pagePath: pathname
        })
      });

      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!resp.ok || !data?.ok) {
        const errText =
          resp.status === 401
            ? 'Please sign in with your workspace account to submit feedback.'
            : (data?.error ?? 'Unable to submit feedback right now.');
        setErrorMsg(errText);
        toast.error(errText);
        return;
      }

      toast.success('Feedback sent to the SignalLedger team. Thank you!');
      setMessage('');
      setCategory('general');
      setOpen(false);
    } catch {
      const netErr = 'Network error while submitting feedback.';
      setErrorMsg(netErr);
      toast.error(netErr);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        type='button'
        onClick={() => {
          setErrorMsg(null);
          setOpen(true);
        }}
        className='border-border bg-card text-muted-foreground hover:text-foreground hover:border-foreground/30 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] transition-colors'
      >
        Feedback
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className='glass-panel border-border/80 rounded-2xl p-6 sm:max-w-md'>
          <DialogHeader>
            <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
              Product &amp; Signal Accuracy
            </p>
            <DialogTitle className='text-foreground text-lg font-semibold'>
              Send Feedback
            </DialogTitle>
            <DialogDescription className='text-muted-foreground text-xs'>
              Report entity matching gaps, request FDA/ClinicalTrials filters, or share product
              notes with our engineering team.
            </DialogDescription>
          </DialogHeader>

          {!isAuthenticated ? (
            <div className='border-border bg-card mt-2 space-y-3 rounded-xl border p-4'>
              <p className='text-foreground text-xs leading-relaxed'>
                Direct feedback logging requires an authenticated workspace session so we can attach
                it to your tenant record.
              </p>
              <div className='flex flex-wrap items-center gap-2'>
                <Link
                  href='/login'
                  onClick={() => setOpen(false)}
                  className='bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-8 items-center rounded-lg px-3.5 font-mono text-xs font-medium transition-colors'
                >
                  Sign In →
                </Link>
                <a
                  href='mailto:pilots@signalledger.ai?subject=SignalLedger%20Feedback'
                  className='border-border bg-background text-foreground inline-flex h-8 items-center rounded-lg border px-3 font-mono text-xs transition-colors'
                >
                  Email Team
                </a>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className='mt-2 space-y-4'>
              <div>
                <span className='text-muted-foreground mb-1.5 block font-mono text-[11px] uppercase'>
                  Category
                </span>
                <div className='grid grid-cols-2 gap-2'>
                  {CATEGORIES.map((item) => {
                    const active = category === item.id;
                    return (
                      <button
                        key={item.id}
                        type='button'
                        onClick={() => setCategory(item.id)}
                        className={`cursor-pointer rounded-lg border px-3 py-1.5 text-left font-mono text-xs transition-colors ${
                          active
                            ? 'border-signal-active bg-signal-active/10 text-foreground font-medium'
                            : 'border-border bg-card text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className='block'>
                <span className='text-muted-foreground mb-1.5 block font-mono text-[11px] uppercase'>
                  Details ({message.length}/2000)
                </span>
                <textarea
                  rows={4}
                  required
                  minLength={3}
                  maxLength={2000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder='Describe an account match issue, missing CFR field, or workflow idea...'
                  className='border-input bg-card text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-primary/20 w-full rounded-xl border px-3 py-2 text-xs outline-none focus:ring-2'
                />
              </label>

              {errorMsg && (
                <p className='text-destructive text-xs font-medium' role='alert'>
                  {errorMsg}
                </p>
              )}

              <div className='flex items-center justify-between gap-2 pt-1'>
                <span className='text-muted-foreground truncate font-mono text-[10px]'>
                  Page: {pathname}
                </span>
                <button
                  type='submit'
                  disabled={submitting}
                  className='bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 shrink-0 cursor-pointer items-center rounded-lg px-4 font-mono text-xs font-medium transition-colors disabled:opacity-50'
                >
                  {submitting ? 'Sending...' : 'Submit Feedback'}
                </button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
