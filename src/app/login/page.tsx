import { AuthPortal } from '@/components/auth/auth-portal';

interface LoginPageProps {
  searchParams: Promise<{ next?: string; error?: string }>;
}

const ERROR_COPY: Record<string, string> = {
  auth_callback_failed:
    'Authentication failed. Please sign in with your email and password or launch the Demo Sandbox.',
  missing_code: 'Unable to complete sign-in from that link. Please enter your email and password.'
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const errorText = params.error ? (ERROR_COPY[params.error] ?? 'Authentication failed.') : null;
  return <AuthPortal mode='login' nextPath={params.next} initialError={errorText} />;
}
