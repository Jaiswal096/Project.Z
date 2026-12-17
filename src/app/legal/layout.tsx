import type { ReactNode } from 'react';
import { LegalShell } from '@/components/legal/legal-shell';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return <LegalShell>{children}</LegalShell>;
}
