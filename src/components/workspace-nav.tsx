'use client';

import { type ReactNode, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { FeedbackDialogButton } from '@/components/feedback-dialog';
import { useWorkspace } from '@/components/workspace-context';

interface WorkspaceNavProps {
  rightSlot?: ReactNode;
  breadcrumb?: string;
}

const NAV_ITEMS = [
  { href: '/dashboard/prospects', label: 'Prospects', matchPrefix: '/dashboard/prospects' },
  { href: '/dashboard/watchers', label: 'BYOS Watchers', matchPrefix: '/dashboard/watchers' },
  { href: '/dashboard/backtest', label: 'CRM Backtester', matchPrefix: '/dashboard/backtest' },
  { href: '/dashboard/integrations', label: 'Slack & MCP', matchPrefix: '/dashboard/integrations' }
];

export function WorkspaceNav({ rightSlot, breadcrumb }: WorkspaceNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const workspace = useWorkspace();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch('/api/auth/demo', { method: 'DELETE' });
      toast.success('Signed out of workspace');
      router.push('/');
      router.refresh();
    } catch {
      toast.error('Failed to sign out');
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header
      data-surface='editorial-light'
      className='sticky top-0 z-30 border-b border-border/70 bg-card/80 backdrop-blur-xl print:hidden'
    >
      <div className='mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6'>
        <div className='flex min-w-0 items-center gap-5'>
          <Link href='/' className='flex shrink-0 items-center gap-2'>
            <span className='flex h-6 w-6 items-center justify-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground'>
              S
            </span>
            <span className='text-sm font-semibold tracking-tight text-foreground'>
              SignalLedger
            </span>
          </Link>

          <nav className='flex items-center gap-1 overflow-x-auto text-xs font-medium'>
            {NAV_ITEMS.map((item) => {
              const isActive =
                pathname === item.href || pathname.startsWith(`${item.matchPrefix}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative whitespace-nowrap rounded-md px-2.5 py-1.5 transition-colors ${
                    isActive
                      ? 'text-primary-foreground'
                      : 'text-muted-foreground hover:bg-secondary/80 hover:text-foreground'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId='active-workspace-pill'
                      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                      className='absolute inset-0 rounded-md bg-primary'
                    />
                  )}
                  <span className='relative z-10'>{item.label}</span>
                </Link>
              );
            })}
            <Link
              href='/'
              className='hidden whitespace-nowrap rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-secondary/80 hover:text-foreground md:inline-block'
            >
              60s Live Audit
            </Link>
          </nav>

          {breadcrumb && (
            <span className='hidden truncate font-mono text-[11px] text-muted-foreground/75 xl:inline'>
              / {breadcrumb}
            </span>
          )}
        </div>

        <div className='flex shrink-0 items-center gap-2.5'>
          <button
            type='button'
            onClick={() =>
              window.dispatchEvent(new CustomEvent('signalledger:open-command-palette'))
            }
            aria-label='Open command palette'
            className='hidden cursor-pointer items-center gap-1.5 rounded-lg border border-border/80 bg-background/70 px-2.5 py-1 font-mono text-[11px] text-muted-foreground shadow-xs transition-colors hover:border-ring hover:text-foreground sm:inline-flex'
          >
            <span>Search</span>
            <kbd className='rounded border border-border bg-card px-1 py-0.5 text-[10px] leading-none text-muted-foreground'>
              ⌘K
            </kbd>
          </button>

          {workspace?.mode === 'authenticated' ? (
            <div className='hidden items-center gap-1.5 rounded-lg border border-border/80 bg-background/70 px-2.5 py-1 font-mono text-[11px] text-muted-foreground md:inline-flex'>
              <span className='max-w-[140px] truncate text-foreground'>
                {workspace.workspaceName}
              </span>
              <span>·</span>
              <span className='uppercase'>{workspace.planTier}</span>
              <span className='text-border'>|</span>
              <button
                type='button'
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                className='cursor-pointer text-foreground/80 transition-colors hover:text-foreground disabled:opacity-50'
              >
                {signingOut ? '...' : 'Sign out'}
              </button>
            </div>
          ) : (
            <div className='hidden items-center gap-1.5 rounded-lg border border-border/80 bg-background/70 px-2.5 py-1 font-mono text-[11px] text-muted-foreground md:inline-flex'>
              <span>Demo Sandbox</span>
              <span className='text-border'>·</span>
              <Link
                href={`/login?next=${encodeURIComponent(pathname || '/dashboard/prospects')}`}
                className='font-medium text-foreground underline-offset-2 hover:underline'
              >
                Sign in
              </Link>
            </div>
          )}

          <Link
            href='/dashboard/settings'
            className={`hidden rounded-lg border px-2.5 py-1 font-mono text-[11px] transition-colors sm:inline-flex ${
              pathname.startsWith('/dashboard/settings')
                ? 'border-signal-active/50 bg-signal-active/10 text-foreground font-medium'
                : 'border-border bg-card text-muted-foreground hover:text-foreground hover:border-foreground/30'
            }`}
          >
            Settings
          </Link>

          <FeedbackDialogButton />

          {rightSlot}
        </div>
      </div>
    </header>
  );
}
