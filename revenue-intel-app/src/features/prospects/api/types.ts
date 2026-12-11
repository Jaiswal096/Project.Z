export type SignalCategory = 'loan' | 'permit' | 'customs' | 'hiring' | 'filing';

export type WindowStatus = 'reach_out_now' | 'window_opening' | 'monitoring';

export type ProspectStatus = 'Qualified' | 'Active Window' | 'Watchlist';

export interface SignalRecord {
  id: string;
  date: string;
  displayDate: string;
  category: SignalCategory;
  source: string;
  title: string;
  summary: string;
  implication: string;
}

export interface Stakeholder {
  name: string;
  role: string;
  department: string;
  introPath: string;
  outreachHook: string;
}

export interface ContactWindow {
  status: WindowStatus;
  statusLabel: string;
  daysLeft: number;
  progressPercent: number;
  moneyMovedDate: string;
  bestWindowEndDate: string;
  windowClosesDate: string;
}

export interface ProspectAccount {
  id: number;
  slug: string;
  companyName: string;
  domain: string;
  tagline: string;
  industry: string;
  staffRange: string;
  headquarters: string;
  status: ProspectStatus;
  score: number;
  sourceCount: number;
  contactWindow: ContactWindow;
  signals: SignalRecord[];
  stakeholders: Stakeholder[];
  recommendedOpener: string;
  isSample: boolean;
}

export type ProspectFilters = {
  page?: number;
  limit?: number;
  status?: string;
  search?: string;
  sort?: string;
};

export interface ProspectsResponse {
  success: boolean;
  total_prospects: number;
  offset: number;
  limit: number;
  prospects: ProspectAccount[];
}

export interface ProspectByIdResponse {
  success: boolean;
  prospect: ProspectAccount | null;
}

export interface LiveAuditResult {
  normalizedDomain: string;
  displayUrl: string;
  companyName: string;
  industry: string;
  headquarters: string;
  liveSiteTitle: string | null;
  liveFetchStatus: 'verified_live' | 'matched_registry' | 'synthesized_from_domain';
  contactWindow: ContactWindow;
  signals: SignalRecord[];
  primaryStakeholder: Stakeholder;
  recommendedOpener: string;
  linkedProspectId: number | null;
}
