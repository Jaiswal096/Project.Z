import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { getAuthMode } from '@/lib/auth-mode';

export default async function Dashboard() {
  if (getAuthMode().allowUnauthenticatedDashboard) {
    redirect('/dashboard/prospects');
  }

  const { userId } = await auth();

  if (!userId) {
    return redirect('/auth/sign-in');
  } else {
    redirect('/dashboard/overview');
  }
}
