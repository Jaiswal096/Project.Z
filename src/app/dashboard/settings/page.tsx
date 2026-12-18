import type { Metadata } from 'next';
import { AccountCustomizer } from '@/features/settings/components/account-customizer';

export const metadata: Metadata = {
  title: 'Workspace Settings · SignalLedger',
  description: 'Configure surface theme, accent color, density, and workspace preferences.'
};

export default function SettingsPage() {
  return <AccountCustomizer />;
}
