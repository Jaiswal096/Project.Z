import { Skeleton } from '@/components/ui/skeleton';

const TIMELINE_SLOTS = [1, 2, 3];

export default function AccountDossierLoading() {
  return (
    <div data-surface='editorial-light' className='bg-background text-foreground min-h-screen'>
      <div className='border-border/70 bg-card/80 sticky top-0 z-30 h-14 border-b backdrop-blur-xl' />

      <main className='mx-auto max-w-7xl px-4 py-8 sm:px-6'>
        <div className='glass-panel rounded-2xl p-6'>
          <div className='flex flex-wrap items-start justify-between gap-4'>
            <div className='space-y-2.5'>
              <Skeleton className='h-3 w-40' />
              <Skeleton className='h-8 w-72' />
              <Skeleton className='h-4 w-96 max-w-full' />
            </div>
            <Skeleton className='h-14 w-36 rounded-xl' />
          </div>
        </div>

        <div className='mt-6 grid gap-6 lg:grid-cols-12'>
          <div className='space-y-4 lg:col-span-7'>
            {TIMELINE_SLOTS.map((slot) => (
              <div key={slot} className='glass-card rounded-2xl p-5'>
                <div className='flex items-center justify-between'>
                  <Skeleton className='h-5 w-28 rounded-full' />
                  <Skeleton className='h-3 w-20' />
                </div>
                <Skeleton className='mt-3 h-4 w-3/4' />
                <Skeleton className='mt-2 h-3.5 w-full' />
              </div>
            ))}
          </div>

          <div className='lg:col-span-5'>
            <div className='glass-panel rounded-2xl p-5'>
              <Skeleton className='h-10 w-full rounded-xl' />
              <div className='mt-5 space-y-3'>
                <Skeleton className='h-24 w-full rounded-xl' />
                <Skeleton className='h-44 w-full rounded-xl' />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
