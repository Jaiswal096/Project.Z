import KBar from '@/components/kbar';
import AppSidebar from '@/components/layout/app-sidebar';
import Header from '@/components/layout/header';
import { InfoSidebar } from '@/components/layout/info-sidebar';
import { InfobarProvider } from '@/components/ui/infobar';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { WorkspaceProvider } from '@/components/workspace-context';
import { getAuthMode } from '@/lib/auth-mode';
import { getActiveWorkspaceContext } from '@/lib/supabase/server';
import { auth } from '@clerk/nextjs/server';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { CSSProperties, ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'SignalLedger Workspace',
  description: 'Verified B2B Buying-Window Intelligence Platform',
  robots: {
    index: false,
    follow: false
  }
};

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const authMode = getAuthMode();

  if (authMode.hasClerkKeys) {
    // Defense in depth: every /dashboard page also calls auth.protect() itself
    await auth.protect();
    const cookieStore = await cookies();
    const defaultOpen = cookieStore.get('sidebar_state')?.value === 'true';
    return (
      <KBar>
        <SidebarProvider
          defaultOpen={defaultOpen}
          className='h-dvh'
          style={{ '--sidebar-width-icon': '2.375rem' } as CSSProperties}
        >
          <a
            href='#main-content'
            className='bg-background ring-ring sr-only rounded-md px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:absolute focus:top-2 focus:start-2 focus:z-50 focus:ring-2'
          >
            Skip to content
          </a>
          <AppSidebar />
          <SidebarInset
            id='main-content'
            tabIndex={-1}
            className='md:ring-foreground/10 min-h-0 min-w-0 overflow-hidden outline-none md:ring-1 md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-0.5'
          >
            <Header />
            <InfobarProvider defaultOpen={false} className='min-h-0'>
              <div
                data-slot='page-scroller'
                className='flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto'
              >
                {children}
              </div>
              <InfoSidebar side='right' />
            </InfobarProvider>
          </SidebarInset>
        </SidebarProvider>
      </KBar>
    );
  }

  const workspaceCtx = await getActiveWorkspaceContext();
  if (!workspaceCtx) {
    redirect('/login');
  }

  return (
    <WorkspaceProvider
      value={{
        mode: workspaceCtx.mode,
        workspaceName: workspaceCtx.workspaceName,
        planTier: workspaceCtx.planTier,
        email: workspaceCtx.email
      }}
    >
      {children}
    </WorkspaceProvider>
  );
}
