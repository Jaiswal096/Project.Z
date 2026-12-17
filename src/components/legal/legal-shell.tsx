'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SiteFooter } from '@/components/site-footer';

interface LegalShellProps {
  children: ReactNode;
}

const LEGAL_NAV = [
  { href: '/legal/privacy', label: 'Privacy' },
  { href: '/legal/terms', label: 'Terms' },
  { href: '/legal/dpa', label: 'DPA & Sub-processors' },
  { href: '/security', label: 'Security' }
];

export function LegalShell({ children }: LegalShellProps) {
  const pathname = usePathname();

  return (
    <div
      data-surface='editorial-light'
      className='bg-background text-foreground selection:bg-primary selection:text-primary-foreground relative flex min-h-screen flex-col antialiased'
    >
      <div
        aria-hidden='true'
        className='bg-acrylic-noise pointer-events-none fixed inset-0 z-0 opacity-[0.025]'
      />
      <div
        aria-hidden='true'
        className='bg-editorial-grid pointer-events-none fixed inset-0 z-0 opacity-60'
      />
      <div
        aria-hidden='true'
        className='bg-hero-bloom-warm pointer-events-none fixed -top-24 left-1/4 z-0 h-80 w-96 -translate-x-1/2 rounded-full blur-3xl'
      />
      <div
        aria-hidden='true'
        className='bg-hero-bloom-emerald pointer-events-none fixed right-1/5 bottom-12 z-0 h-72 w-80 translate-x-1/4 rounded-full blur-3xl'
      />

      <header className='border-border/70 bg-background/80 sticky top-0 z-30 border-b backdrop-blur-xl print:hidden'>
        <div className='mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6'>
          <div className='flex items-center gap-4'>
            <Link href='/' className='flex items-center gap-2'>
              <span className='bg-primary text-primary-foreground flex h-6 w-6 items-center justify-center rounded-md font-mono text-xs font-semibold'>
                S
              </span>
              <span className='text-foreground text-sm font-semibold tracking-tight'>
                SignalLedger
              </span>
            </Link>

            <span className='border-border bg-card text-muted-foreground hidden rounded border px-1.5 py-0.5 font-mono text-[10px] sm:inline-block'>
              TRUST &amp; LEGAL
            </span>
          </div>

          <nav className='flex items-center gap-1.5 overflow-x-auto text-xs font-medium'>
            {LEGAL_NAV.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-secondary/80 hover:text-foreground'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <Link
              href='/'
              className='border-border bg-card/80 text-foreground hover:border-foreground/40 ml-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition-colors'
            >
              ← Back to Home
            </Link>
          </nav>
        </div>
      </header>

      <main className='relative z-10 mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6 sm:py-14'>
        <article className='glass-panel rounded-2xl p-6 sm:p-10'>
          <div className='border-border/70 mb-6 flex flex-wrap items-center justify-between gap-2 border-b pb-4'>
            <span className='text-muted-foreground font-mono text-[11px] tracking-wider uppercase'>
              SignalLedger Trust &amp; Governance
            </span>
            <span className='border-border bg-background/80 text-muted-foreground rounded-full border px-2.5 py-0.5 font-mono text-[11px]'>
              Last Updated: December 2026
            </span>
          </div>

          {children}
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
