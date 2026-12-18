'use client';

import type { ReactNode } from 'react';
import { MotionConfig } from 'motion/react';
import { CommandPalette } from '@/components/command-palette';
import { ThemePreferencesProvider } from '@/components/theme-preferences-provider';
import { Toaster } from '@/components/ui/sonner';

interface AppProvidersProps {
  children: ReactNode;
}

export function AppProviders({ children }: AppProvidersProps) {
  return (
    <MotionConfig reducedMotion='user'>
      <ThemePreferencesProvider>
        {children}
        <CommandPalette />
        <Toaster position='bottom-right' />
      </ThemePreferencesProvider>
    </MotionConfig>
  );
}
