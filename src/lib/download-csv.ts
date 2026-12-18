'use client';

import { toast } from 'sonner';

export async function downloadProspectsCsv(
  params: {
    q?: string;
    signalType?: string;
    minConfidence?: number;
    status?: string;
    companyId?: string;
  },
  label: string
): Promise<boolean> {
  const qs = new URLSearchParams();
  if (params.companyId) qs.set('companyId', params.companyId);
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.signalType?.trim()) qs.set('signalType', params.signalType.trim());
  if (typeof params.minConfidence === 'number' && params.minConfidence > 0) {
    qs.set('minConfidence', String(params.minConfidence));
  }
  if (params.status && params.status !== 'all') qs.set('status', params.status);

  const url = `/api/prospects/export${qs.toString() ? `?${qs.toString()}` : ''}`;

  try {
    const resp = await fetch(url);
    if (!resp.ok) {
      const err = (await resp.json().catch(() => null)) as { error?: string } | null;
      toast.error(err?.error ?? 'Failed to export CSV.');
      return false;
    }

    const blob = await resp.blob();
    const disp = resp.headers.get('content-disposition') ?? '';
    const nameMatch = disp.match(/filename="([^"]+)"/i);
    const filename =
      nameMatch?.[1] ??
      `signalledger-healthcare-windows-${new Date().toISOString().slice(0, 10)}.csv`;

    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(blobUrl);

    toast.success(`CSV ready (${label}) — formatted for Clay, Apollo & HubSpot import`);
    return true;
  } catch {
    toast.error('Network error while exporting CSV.');
    return false;
  }
}
