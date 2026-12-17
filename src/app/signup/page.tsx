import { AuthPortal } from '@/components/auth/auth-portal';

interface SignupPageProps {
  searchParams: Promise<{ next?: string; error?: string }>;
}

export default async function SignupPage({ searchParams }: SignupPageProps) {
  const params = await searchParams;
  return <AuthPortal mode='signup' nextPath={params.next} initialError={null} />;
}
