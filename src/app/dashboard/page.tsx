import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';

export default async function Dashboard() {
  const hasClerkKeys = Boolean(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY
  );
  if (
    !hasClerkKeys &&
    process.env.NEXT_PUBLIC_DEV_BYPASS_AUTH === 'true' &&
    process.env.NODE_ENV !== 'production'
  ) {
    redirect('/dashboard/prospects');
  }

  const { userId } = await auth();

  if (!userId) {
    return redirect('/auth/sign-in');
  } else {
    redirect('/dashboard/overview');
  }
}
