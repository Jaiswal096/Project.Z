import { Skeleton } from '@/components/ui/skeleton';

const KPI_SLOTS = [1, 2, 3];
const ROW_SLOTS = [1, 2, 3, 4, 5, 6];

export default function ProspectsLoading() {
  return (
    <div data-surface='editorial-light' className='bg-background text-foreground min-h-screen'>
      <div className='border-border/70 bg-card/80 sticky top-0 z-30 h-14 border-b backdrop-blur-xl' />

      <main className='mx-auto max-w-7xl px-4 py-8 sm:px-6'>
        <div className='flex flex-col justify-between gap-4 sm:flex-row sm:items-end'>
          <div className='space-y-2'>
            <Skeleton className='h-3 w-36' />
            <Skeleton className='h-7 w-64' />
          </div>
          <Skeleton className='h-9 w-52 rounded-lg' />
        </div>

        <div className='mt-6 grid gap-3 sm:grid-cols-3'>
          {KPI_SLOTS.map((slot) => (
            <div key={slot} className='glass-card rounded-xl p-4'>
              <div className='flex items-center justify-between'>
                <Skeleton className='h-4 w-36' />
                <Skeleton className='h-3 w-14' />
              </div>
              <Skeleton className='mt-3 h-3 w-48' />
            </div>
          ))}
        </div>

        <div className='glass-panel mt-5 flex flex-wrap items-center gap-2.5 rounded-xl p-3.5'>
          <Skeleton className='h-9 min-w-[220px] flex-1 rounded-lg' />
          <Skeleton className='h-9 w-36 rounded-lg' />
          <Skeleton className='h-9 w-28 rounded-lg' />
        </div>

        <div className='border-border bg-card mt-4 overflow-hidden rounded-xl border shadow-xs'>
          <div className='border-border bg-background border-b px-4 py-3'>
            <Skeleton className='h-3 w-full max-w-xl' />
          </div>
          <div className='divide-border/70 divide-y'>
            {ROW_SLOTS.map((row) => (
              <div key={row} className='flex items-center justify-between gap-4 px-4 py-4'>
                <div className='space-y-2'>
                  <Skeleton className='h-4 w-44' />
                  <Skeleton className='h-3 w-32' />
                </div>
                <div className='hidden flex-1 space-y-2 md:block'>
                  <Skeleton className='h-3.5 w-3/4' />
                  <Skeleton className='h-3 w-1/2' />
                </div>
                <Skeleton className='h-6 w-16 rounded-full' />
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
