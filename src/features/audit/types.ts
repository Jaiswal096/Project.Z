import type { ProspectListItem, Vertical } from '@/lib/db/types';

export interface ExtractedIcp {
  sellerName: string;
  whatTheySell: string;
  targetBuyers: string[];
  verticals: Vertical[];
  keywords: string[];
  outreachAngle: string;
}

export interface AuditMatchItem extends ProspectListItem {
  personalizedOpener?: string;
}

export interface AuditResponse {
  auditedUrl: string;
  icp: ExtractedIcp;
  matches: AuditMatchItem[];
  meta: {
    extractionMode: 'signalledger-ai' | 'signalledger-heuristic' | string;
    scrapeStatus: 'fetched' | 'fallback_domain_only' | string;
    latencyMs: number;
    cached?: boolean;
  };
}

export const VERTICAL_LABELS: Record<Vertical, string> = {
  healthcare: 'Healthcare & Life Sciences',
  tech_infra: 'Tech Infrastructure',
  public_infra: 'Public & Industrial Infra'
};

export const SIGNAL_TYPE_LABELS: Record<string, string> = {
  fda_510k_clearance: 'FDA 510(k)',
  fda_de_novo_grant: 'FDA De Novo',
  fda_pma_approval: 'FDA PMA',
  clinical_trial_phase3: 'Phase 3 Trial',
  clinical_trial_phase2: 'Phase 2 Trial',
  federal_contract_award: 'Federal Award',
  trust_center_live: 'Trust Center',
  dns_security_identity_stack: 'DNS Security',
  dns_cloud_infra_footprint: 'DNS Cloud',
  github_iac_adoption: 'GitHub IaC',
  github_security_compliance: 'GitHub SecOps',
  github_ai_agent_infra: 'GitHub AI Infra',
  federal_contract_expiration_trap: 'Contract Re-Compete',
  federal_contract_renewal_trap: 'Option-Year Trap',
  fda_recall_displacement: 'FDA Recall',
  fda_cgmp_enforcement_displacement: 'FDA CGMP Action',
  fda_warning_letter: 'FDA Warning Letter',
  fda_warning_letter_displacement: 'FDA Warning Alert'
};

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/**
 * Formats ISO YYYY-MM-DD into compact monospace pill ("NOV 18 '26") without UTC timezone drift.
 */
export function formatShortMonospaceDate(isoDate: string | null | undefined): string {
  if (!isoDate || isoDate.length < 10) return 'DATED';
  const [year, monthStr, dayStr] = isoDate.slice(0, 10).split('-');
  const mIdx = Number.parseInt(monthStr, 10) - 1;
  const day = Number.parseInt(dayStr, 10);
  if (!Number.isFinite(mIdx) || mIdx < 0 || mIdx > 11 || !Number.isFinite(day)) {
    return isoDate.slice(0, 10);
  }
  return `${MONTHS[mIdx]} ${String(day).padStart(2, '0')} '${year.slice(-2)}`;
}

export function formatSignalLabel(signalType: string): string {
  return (
    SIGNAL_TYPE_LABELS[signalType] ??
    signalType
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  );
}
