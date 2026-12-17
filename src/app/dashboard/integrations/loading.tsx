import { Skeleton } from '@/components/ui/skeleton';

export default function IntegrationsLoading() {
  return (
    <div data-surface='editorial-light' className='bg-background text-foreground min-h-screen'>
      <div className='border-border/70 bg-card/80 sticky top-0 z-30 h-14 border-b backdrop-blur-xl' />

      <main className='mx-auto max-w-7xl px-4 py-8 sm:px-6'>
        <div className='max-w-3xl space-y-2.5'>
          <Skeleton className='h-3 w-52' />
          <Skeleton className='h-7 w-80 max-w-full' />
          <Skeleton className='h-4 w-full max-w-2xl' />
        </div>

        <div className='mt-7 grid gap-6 lg:grid-cols-12'>
          <div className='glass-panel rounded-2xl p-6 lg:col-span-6'>
            <Skeleton className='h-6 w-48' />
            <div className='mt-5 space-y-4'>
              <Skeleton className='h-10 w-full rounded-xl' />
              <Skeleton className='h-10 w-full rounded-xl' />
              <div className='flex gap-2.5'>
                <Skeleton className='h-10 w-44 rounded-xl' />
                <Skeleton className='h-10 w-36 rounded-xl' />
              </div>
            </div>
          </div>

          <div className='space-y-6 lg:col-span-6'>
            <div className='glass-card rounded-2xl p-6'>
              <Skeleton className='h-5 w-32' />
              <Skeleton className='mt-4 h-36 w-full rounded-xl' />
            </div>
            <div className='glass-card rounded-2xl p-6'>
              <Skeleton className='h-5 w-44' />
              <Skeleton className='mt-4 h-32 w-full rounded-xl' />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
