import Link from 'next/link';

interface SiteFooterProps {
  compact?: boolean;
}

export function SiteFooter({ compact = false }: SiteFooterProps) {
  return (
    <footer
      data-surface='editorial-light'
      className='border-border/80 bg-card/80 relative z-10 border-t backdrop-blur-md print:hidden'
    >
      <div
        className={`text-muted-foreground mx-auto flex flex-col items-center justify-between gap-4 px-4 text-xs sm:flex-row sm:px-6 ${
          compact ? 'max-w-5xl py-5' : 'max-w-6xl py-6'
        }`}
      >
        <p className='font-mono text-[11px]'>
          SignalLedger · Verified Public-Record Buying Intelligence
        </p>

        <nav
          aria-label='Legal and Trust Navigation'
          className='flex flex-wrap items-center justify-center gap-x-5 gap-y-2 font-mono text-[11px]'
        >
          <Link href='/legal/privacy' className='hover:text-foreground transition-colors'>
            Privacy Policy
          </Link>
          <Link href='/legal/terms' className='hover:text-foreground transition-colors'>
            Terms of Service
          </Link>
          <Link href='/legal/dpa' className='hover:text-foreground transition-colors'>
            DPA &amp; Sub-processors
          </Link>
          <Link href='/security' className='hover:text-foreground transition-colors'>
            Security
          </Link>
        </nav>
      </div>
    </footer>
  );
}
