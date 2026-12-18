'use client';

import { type SubmitEvent, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { SiteFooter } from '@/components/site-footer';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';

interface AuthPortalProps {
  mode: 'login' | 'signup';
  nextPath?: string;
  initialError?: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function sanitizeRelativeNext(raw: string | undefined): string {
  if (!raw) return '/dashboard/prospects';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/dashboard/prospects';
  }
  return trimmed;
}

function mapAuthErrorMessage(raw: string | undefined, fallback: string): string {
  const msg = (raw ?? '').trim();
  if (!msg) return fallback;

  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials') || lower.includes('invalid credentials')) {
    return 'Incorrect email or password. Please try again.';
  }
  if (lower.includes('already exists') || lower.includes('already registered')) {
    return 'An account with this email already exists. Please sign in.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (
    lower.includes('supabase') ||
    lower.includes('next_public_') ||
    lower.includes('apikey') ||
    lower.includes('jwt') ||
    lower.includes('fetch')
  ) {
    return fallback;
  }

  return msg;
}

export function AuthPortal({ mode, nextPath, initialError }: AuthPortalProps) {
  const router = useRouter();
  const safeNext = sanitizeRelativeNext(nextPath);
  const emailId = useId();
  const passwordId = useId();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError ?? null);

  const isLogin = mode === 'login';

  async function signInAndRedirect(cleanEmail: string, rawPassword: string, successToast: string) {
    const authClient = createSupabaseBrowserClient();
    const { error } = await authClient.auth.signInWithPassword({
      email: cleanEmail,
      password: rawPassword
    });

    if (error) {
      const friendly = mapAuthErrorMessage(
        error.message,
        'Unable to sign in with those credentials. Please try again.'
      );
      setErrorMessage(friendly);
      toast.error(friendly);
      return false;
    }

    toast.success(successToast);
    router.push(safeNext);
    router.refresh();
    return true;
  }

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();

    if (!EMAIL_RE.test(cleanEmail) || password.length < 6) {
      const msg = 'Enter a valid email address and a password with at least 6 characters.';
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      if (isLogin) {
        await signInAndRedirect(cleanEmail, password, 'Signed in to SignalLedger');
        return;
      }

      const resp = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password })
      });

      const payload = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!resp.ok || !payload?.ok) {
        const friendly = mapAuthErrorMessage(
          payload?.error,
          'Unable to create your account right now. Please try again.'
        );
        setErrorMessage(friendly);
        toast.error(friendly);
        return;
      }

      await signInAndRedirect(cleanEmail, password, 'Account created — welcome to SignalLedger');
    } catch (err) {
      const friendly = mapAuthErrorMessage(
        err instanceof Error ? err.message : undefined,
        'Unable to reach authentication service right now. Please try again.'
      );
      setErrorMessage(friendly);
      toast.error(friendly);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDemoSandbox() {
    setDemoLoading(true);
    setErrorMessage(null);

    try {
      const resp = await fetch('/api/auth/demo', { method: 'POST' });
      if (!resp.ok) {
        toast.error('Unable to launch demo sandbox right now.');
        return;
      }

      toast.success('Demo Sandbox unlocked for 24 hours');
      router.push(safeNext);
      router.refresh();
    } catch {
      toast.error('Network error while launching Demo Sandbox.');
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div
      data-surface='editorial-light'
      className='bg-background bg-editorial-grid text-foreground relative flex min-h-screen flex-col justify-between overflow-hidden'
    >
      <div className='bg-hero-bloom-warm pointer-events-none absolute -top-24 left-1/4 h-96 w-96 rounded-full blur-3xl' />
      <div className='bg-hero-bloom-emerald pointer-events-none absolute right-1/4 bottom-0 h-96 w-96 rounded-full blur-3xl' />

      <header className='border-border/60 bg-card/75 relative z-10 border-b backdrop-blur-xl'>
        <div className='mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6'>
          <Link href='/' className='flex items-center gap-2'>
            <span className='bg-primary text-primary-foreground flex h-6 w-6 items-center justify-center rounded-md font-mono text-xs font-semibold'>
              S
            </span>
            <span className='text-sm font-semibold tracking-tight'>SignalLedger</span>
          </Link>

          <div className='flex items-center gap-4 text-xs font-medium'>
            <Link
              href='/'
              className='text-muted-foreground hover:text-foreground transition-colors'
            >
              ← 60s Live Audit
            </Link>
            <Link href={isLogin ? '/signup' : '/login'} className='text-foreground hover:underline'>
              {isLogin ? 'Create account' : 'Sign in'}
            </Link>
          </div>
        </div>
      </header>

      <main className='relative z-10 mx-auto flex w-full max-w-md flex-1 items-center px-4 py-12'>
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className='glass-panel w-full rounded-2xl p-6 sm:p-8'
        >
          <p className='text-muted-foreground font-mono text-[10px] tracking-wider uppercase'>
            {isLogin ? 'Workspace Sign In' : 'Create Your Account'}
          </p>
          <h1 className='mt-1.5 text-2xl font-semibold tracking-tight'>
            {isLogin ? 'Sign in to ' : 'Get started with '}
            <span className='font-serif font-normal italic'>SignalLedger</span>
          </h1>
          <p className='text-muted-foreground mt-2 text-xs leading-relaxed'>
            {isLogin
              ? 'Enter your email and password to access your buying-window workspace.'
              : 'Enter your email and password to create your private workspace immediately.'}
          </p>

          {errorMessage && (
            <div
              role='alert'
              className='border-destructive/30 bg-destructive/10 text-destructive mt-5 rounded-xl border px-4 py-3 text-xs'
            >
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className='mt-5 space-y-4'>
            <div>
              <label
                htmlFor={emailId}
                className='text-muted-foreground block font-mono text-[10px] tracking-wider uppercase'
              >
                Email
              </label>
              <input
                id={emailId}
                type='email'
                required
                autoComplete='email'
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder='you@company.com'
                disabled={submitting || demoLoading}
                className='border-input bg-background/80 text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:bg-card mt-1.5 h-10 w-full rounded-xl border px-3 text-sm focus:outline-none'
              />
            </div>

            <div>
              <label
                htmlFor={passwordId}
                className='text-muted-foreground block font-mono text-[10px] tracking-wider uppercase'
              >
                Password
              </label>
              <input
                id={passwordId}
                type='password'
                required
                minLength={6}
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder='Minimum 6 characters'
                disabled={submitting || demoLoading}
                className='border-input bg-background/80 text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:bg-card mt-1.5 h-10 w-full rounded-xl border px-3 text-sm focus:outline-none'
              />
            </div>

            {!isLogin && (
              <p className='text-muted-foreground text-xs leading-relaxed'>
                By creating an account, you agree to SignalLedger&apos;s{' '}
                <Link href='/legal/terms' className='text-foreground font-medium underline'>
                  Terms of Service
                </Link>{' '}
                and{' '}
                <Link href='/legal/privacy' className='text-foreground font-medium underline'>
                  Privacy Policy
                </Link>
                .
              </p>
            )}

            <button
              type='submit'
              disabled={submitting || demoLoading}
              className='bg-primary text-primary-foreground hover:bg-primary/90 w-full cursor-pointer rounded-xl py-2.5 font-mono text-xs font-medium transition-colors disabled:opacity-60'
            >
              {submitting
                ? isLogin
                  ? 'Signing in...'
                  : 'Creating account...'
                : isLogin
                  ? 'Sign In →'
                  : 'Create Account →'}
            </button>
          </form>

          {isLogin && (
            <>
              <div className='my-5 flex items-center gap-3'>
                <span className='bg-border h-px flex-1' />
                <span className='text-muted-foreground font-mono text-[10px] uppercase'>or</span>
                <span className='bg-border h-px flex-1' />
              </div>

              <button
                type='button'
                disabled={submitting || demoLoading}
                onClick={() => void handleDemoSandbox()}
                className='glass-card text-foreground w-full cursor-pointer rounded-xl px-4 py-2.5 font-mono text-xs font-medium disabled:opacity-60'
              >
                {demoLoading ? 'Launching Demo Sandbox...' : 'Launch 1-Click Demo Sandbox →'}
              </button>
            </>
          )}

          <p className='text-muted-foreground mt-4 text-center text-xs'>
            {isLogin ? 'New to SignalLedger?' : 'Already have an account?'}{' '}
            <Link
              href={isLogin ? '/signup' : '/login'}
              className='text-foreground font-medium hover:underline'
            >
              {isLogin ? 'Create account' : 'Sign in'}
            </Link>
          </p>
        </motion.div>
      </main>

      <SiteFooter compact />
    </div>
  );
}
