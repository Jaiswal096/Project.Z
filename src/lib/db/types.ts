export type Vertical = 'healthcare' | 'tech_infra' | 'public_infra';
export type WindowStatus = 'open' | 'closing' | 'closed';
export type DealOutcome = 'won' | 'lost';

export interface Company {
  id: string;
  canonicalName: string;
  normalizedName: string;
  domain: string | null;
  vertical: Vertical;
  hqCity: string | null;
  hqState: string | null;
  ueiOrEin: string | null;
  employeeBand: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyAlias {
  id: string;
  companyId: string;
  rawName: string;
  rawAddress: string | null;
  sourceSystem: string;
  matchConfidence: number;
  createdAt: string;
}

export interface WarningLetterMetadata {
  cfrCitations: string[];
  deficiencyCategories: string[];
  remediationUrgency: 'critical' | 'high' | 'moderate' | string;
  issuingOffice: string | null;
  postedDate: string | null;
  issueDate: string | null;
  cmsCaseNumber: string | null;
}

export interface SignalEvent {
  id: string;
  companyId: string;
  vertical: Vertical;
  signalType: string;
  eventDate: string;
  title: string;
  summary: string;
  sourceUrl: string;
  ingestedAt: string;
  warningMetadata?: WarningLetterMetadata | null;
}

export interface BuyingWindow {
  id: string;
  companyId: string;
  status: WindowStatus;
  windowOpenDate: string;
  windowCloseDate: string;
  whyNow: string;
  confidenceScore: number;
  citedEventIds: string[];
  decisionMakerRoles: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ReasoningTrace {
  id: string;
  buyingWindowId: string;
  modelVersion: string;
  inputEventIds: string[];
  stepByStepLogic: string;
  tokenCount: number;
  createdAt: string;
}

export interface ProspectListItem {
  company: Company;
  activeWindow: BuyingWindow;
  signalCount: number;
  latestEventDate: string | null;
  recentSignals: Pick<
    SignalEvent,
    'id' | 'signalType' | 'eventDate' | 'title' | 'sourceUrl' | 'warningMetadata'
  >[];
}

export interface AccountDossier {
  company: Company;
  aliases: CompanyAlias[];
  signals: SignalEvent[];
  windows: BuyingWindow[];
  traces: ReasoningTrace[];
}

export interface ProspectQueryParams {
  vertical?: Vertical;
  status?: WindowStatus;
  minConfidence?: number;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface PaginatedProspects {
  items: ProspectListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface IcpMatchQuery {
  verticals: Vertical[];
  keywords: string[];
  limit?: number;
}

export interface RevenueIntelRepository {
  listProspects(params: ProspectQueryParams): Promise<PaginatedProspects>;
  getAccountDossier(companyId: string): Promise<AccountDossier | null>;
  matchAccountsForIcp(query: IcpMatchQuery): Promise<ProspectListItem[]>;
  getVerticalStats(): Promise<
    Record<Vertical, { companies: number; openWindows: number; signals: number }>
  >;
}
