import { Suspense } from 'react';
import { auth } from '@clerk/nextjs/server';
import { HydrationBoundary, dehydrate, noop } from '@tanstack/react-query';
import { notFound } from 'next/navigation';
import PageContainer from '@/components/layout/page-container';
import { getProspectById } from '@/features/prospects/api/data';
import { prospectQueries } from '@/features/prospects/api/queries';
import { ProspectDossier } from '@/features/prospects/components/prospect-dossier';
import { getQueryClient } from '@/lib/query-client';

export const metadata = {
  title: 'Dashboard: Account Dossier'
};

type PageProps = {
  params: Promise<{ prospectId: string }>;
};

export default async function ProspectDossierPage(props: PageProps) {
  await auth.protect();

  const { prospectId } = await props.params;
  const numericId = Number(prospectId);
  if (!Number.isFinite(numericId)) {
    notFound();
  }

  const queryClient = getQueryClient();
  void queryClient
    .query({ ...prospectQueries.detail(numericId), queryFn: () => getProspectById(numericId) })
    .catch(noop);

  return (
    <PageContainer>
      <HydrationBoundary state={dehydrate(queryClient)}>
        <Suspense fallback={<div className='bg-muted h-96 w-full animate-pulse rounded-xl' />}>
          <ProspectDossier prospectId={numericId} />
        </Suspense>
      </HydrationBoundary>
    </PageContainer>
  );
}
