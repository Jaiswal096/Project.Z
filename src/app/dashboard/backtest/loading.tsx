import { Skeleton } from '@/components/ui/skeleton';

const KPI_SLOTS = [1, 2, 3, 4];

export default function BacktestLoading() {
  return (
    <div data-surface='editorial-light' className='bg-background text-foreground min-h-screen'>
      <div className='border-border/70 bg-card/80 sticky top-0 z-30 h-14 border-b backdrop-blur-xl' />

      <main className='mx-auto max-w-7xl px-4 py-8 sm:px-6'>
        <div className='glass-panel rounded-2xl p-6'>
          <div className='flex flex-col justify-between gap-5 lg:flex-row lg:items-end'>
            <div className='max-w-2xl space-y-2.5'>
              <Skeleton className='h-3 w-44' />
              <Skeleton className='h-7 w-72 max-w-full' />
              <Skeleton className='h-4 w-full max-w-xl' />
            </div>
            <div className='flex gap-2.5'>
              <Skeleton className='h-10 w-36 rounded-xl' />
              <Skeleton className='h-10 w-52 rounded-xl' />
            </div>
          </div>
          <div className='border-border/70 mt-5 grid gap-4 border-t pt-4 sm:grid-cols-2 lg:max-w-xl'>
            <Skeleton className='h-10 w-full rounded-lg' />
            <Skeleton className='h-10 w-full rounded-lg' />
          </div>
        </div>

        <div className='mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4'>
          {KPI_SLOTS.map((slot) => (
            <div key={slot} className='glass-card rounded-xl p-5'>
              <Skeleton className='h-3 w-32' />
              <Skeleton className='mt-3 h-8 w-24' />
              <Skeleton className='mt-2 h-3 w-40' />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
