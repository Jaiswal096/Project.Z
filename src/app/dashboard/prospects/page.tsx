import { auth } from '@clerk/nextjs/server';
import Link from 'next/link';
import type { SearchParams } from 'nuqs/server';
import { Icons } from '@/components/icons';
import PageContainer from '@/components/layout/page-container';
import { buttonVariants } from '@/components/ui/button';
import ProspectListingPage from '@/features/prospects/components/prospect-listing';
import { searchParamsCache } from '@/lib/searchparams';
import { cn } from '@/lib/utils';

export const metadata = {
  title: 'Dashboard: Prospects'
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

export default async function ProspectsPage(props: PageProps) {
  await auth.protect();

  const searchParams = await props.searchParams;
  searchParamsCache.parse(searchParams);

  return (
    <PageContainer
      pageTitle='Prospects'
      pageDescription='Public-record buying windows, chronological filings, and account dossiers.'
      pageHeaderAction={
        <Link href='/' className={cn(buttonVariants({ variant: 'outline' }), 'text-xs md:text-sm')}>
          <Icons.globe className='mr-2 size-4' /> Run Live URL Audit
        </Link>
      }
    >
      <ProspectListingPage />
    </PageContainer>
  );
}
