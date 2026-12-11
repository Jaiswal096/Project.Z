import { apiClient, toSearchParams } from '@/lib/api-client';
import type {
  LiveAuditResult,
  ProspectByIdResponse,
  ProspectFilters,
  ProspectsResponse
} from './types';

export async function getProspects(filters: ProspectFilters): Promise<ProspectsResponse> {
  return apiClient<ProspectsResponse>(`/prospects?${toSearchParams(filters)}`);
}

export async function getProspectById(id: number): Promise<ProspectByIdResponse> {
  return apiClient<ProspectByIdResponse>(`/prospects/${id}`);
}

export async function runCompanyUrlAudit(url: string): Promise<LiveAuditResult> {
  const res = await fetch('/api/audit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url })
  });

  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? 'Unable to audit company URL.');
  }

  return res.json() as Promise<LiveAuditResult>;
}
