import { auditCompanyUrl, getProspectById } from '@/features/prospects/api/data';
import { LandingPageView } from '@/features/landing/components/landing-page-view';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Revenue Intel — Know the moment they’re ready to buy',
  description:
    'Editorial buying-window signal intelligence linking SBA loans, municipal permits, and customs filings into timed prospect dossiers.'
};

export default async function HomePage() {
  const [initialAudit, sampleDossier] = await Promise.all([
    auditCompanyUrl('cardlewicktruck.com'),
    getProspectById(1)
  ]);

  if (!sampleDossier.success || !sampleDossier.prospect) {
    return null;
  }

  return <LandingPageView initialAudit={initialAudit} sampleAccount={sampleDossier.prospect} />;
}
