'use client';

import { createContext, useContext, type ReactNode } from 'react';

export interface WorkspaceBannerInfo {
  mode: 'authenticated' | 'demo_sandbox';
  workspaceName: string;
  planTier: 'free' | 'pro' | 'team';
  email: string | null;
}

const WorkspaceReactContext = createContext<WorkspaceBannerInfo | null>(null);

export function WorkspaceProvider({
  value,
  children
}: {
  value: WorkspaceBannerInfo | null;
  children: ReactNode;
}) {
  return <WorkspaceReactContext value={value}>{children}</WorkspaceReactContext>;
}

export function useWorkspace(): WorkspaceBannerInfo | null {
  return useContext(WorkspaceReactContext);
}
