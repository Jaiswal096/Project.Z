import { Skeleton } from '@/components/ui/skeleton';

const RULE_SLOTS = [1, 2, 3];

export default function WatchersLoading() {
  return (
    <div data-surface='editorial-light' className='bg-background text-foreground min-h-screen'>
      <div className='border-border/70 bg-card/80 sticky top-0 z-30 h-14 border-b backdrop-blur-xl' />

      <main className='mx-auto max-w-7xl px-4 py-8 sm:px-6'>
        <div className='max-w-3xl space-y-2.5'>
          <Skeleton className='h-3 w-48' />
          <Skeleton className='h-7 w-80 max-w-full' />
          <Skeleton className='h-4 w-full max-w-2xl' />
        </div>

        <div className='glass-panel mt-6 rounded-2xl p-5'>
          <Skeleton className='h-3 w-44' />
          <div className='mt-3 flex flex-col gap-2.5 sm:flex-row'>
            <Skeleton className='h-11 flex-1 rounded-xl' />
            <Skeleton className='h-11 w-48 rounded-xl' />
          </div>
        </div>

        <div className='glass-card mt-8 rounded-2xl p-6'>
          <Skeleton className='h-5 w-56' />
          <div className='mt-4 space-y-3'>
            {RULE_SLOTS.map((slot) => (
              <div
                key={slot}
                className='border-border bg-background flex items-center justify-between gap-4 rounded-xl border p-4'
              >
                <div className='space-y-2'>
                  <Skeleton className='h-4 w-36' />
                  <Skeleton className='h-4 w-64' />
                </div>
                <Skeleton className='h-8 w-28 rounded-lg' />
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
