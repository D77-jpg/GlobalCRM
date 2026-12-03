export type SalesWorkCheck = 'profile' | 'signals' | 'fit' | 'approach';
export type SalesWorkStatus = 'pending' | 'in_progress' | 'completed';
export type SalesWorkCoopMission = 'cross_channel' | 'gatekeeper' | 'closing' | 'bespoke';
export type SalesWorkVisualTheme = 'packaging' | 'industrial' | 'lifestyle' | 'general';

export interface SalesWorkVisualBackdrop {
  kind: 'product' | 'project' | 'theme';
  theme: SalesWorkVisualTheme;
  variant?: number;
  imageUrl?: string;
  productName?: string;
}

export interface SalesWorkTask {
  id: string;
  customerId: string;
  assignedTo: string;
  sourceKind: 'automation' | 'next_step' | 'precision';
  title: string;
  reason: string;
  originDay: string;
  plannedDay: string;
  timezone: string;
  status: SalesWorkStatus;
  version: number;
  checks: SalesWorkCheck[];
  note: string;
  nextAction: string;
  nextDay: string | null;
  analysisId: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  reviewRequired?: boolean;
  history?: {
    at: string;
    by: string;
    action: 'arranged' | 'start' | 'save' | 'complete' | 'defer';
    day: string;
    note: string;
    checks: SalesWorkCheck[];
    nextAction: string;
    nextDay: string | null;
  }[];
}

export interface SalesWorkAutoProgress {
  currentStep: number;
  totalSteps: number;
  latestStatus: string;
  daysSinceLast: number | null;
  nextRunAt: string | null;
  paused: boolean;
  pausedReason: string;
  timingHint: string;
}

export interface SalesWorkTrustAsset {
  id: string;
  kind: 'proof' | 'offer' | 'product';
  label: string;
  text: string;
}

export interface SalesWorkSynergySummary {
  windowDays: number;
  completedThisWeek: number;
  contactsEnriched: number;
  crossChannelDone: number;
  quotesAdvanced: number;
  disqualifiedSaved: number;
  focusTagged: number;
}

export interface SalesWorkListCustomer {
  name: string;
  company: string;
  country?: string;
  industry?: string;
  grade?: string;
  status?: string;
  hasEmail?: boolean;
  isGenericEmail?: boolean;
  mission?: SalesWorkCoopMission;
  timezone?: string;
  localTime?: string;
  isWorkingNow?: boolean;
  autoStep?: number;
  daysSinceLastLetter?: number | null;
  quoteStaleDays?: number | null;
  focusTags?: string[];
}

export interface SalesWorkList {
  day: string;
  timezone: string;
  target: number | null;
  items: (SalesWorkTask & { customer: SalesWorkListCustomer })[];
  total: number;
  page: number;
  limit: number;
  stats: { total: number; pending: number; inProgress: number; completed: number; overdue: number };
}

export interface SalesWorkAnalysisSnapshot {
  id: string;
  createdAt?: string;
  outreachStep?: number | null;
  facts: { text: string }[];
  gaps: { text: string }[];
  recommendations: { text: string }[];
  emailDraft?: { subject: string; bodyText: string } | null;
}

export interface SalesWorkDetail {
  task: SalesWorkTask;
  customer: {
    id: string;
    name: string;
    company: string;
    email?: string;
    isGenericEmail?: boolean;
    mission?: SalesWorkCoopMission;
    coop?: { autoSummary: string; humanGuidance: string };
    autoProgress?: SalesWorkAutoProgress;
    trustAssets?: SalesWorkTrustAsset[];
    focusTags?: string[];
    isWorkingNow?: boolean;
    localTime?: string;
    quoteStaleDays?: number | null;
    visualBackdrop?: SalesWorkVisualBackdrop;
    phone?: string;
    title?: string;
    website: string;
    industry: string;
    country: string;
    timezone?: string;
    grade?: string;
    whatsapp?: string;
    linkedin?: string;
    instagram?: string;
    facebook?: string;
    address?: string;
    leadSource?: string;
    priority?: string;
    nextFollowUpAt?: string | null;
    productCategory?: string;
    productModel?: string;
    sampleStatus?: string;
    interestedProducts: string;
    expectedQuantity?: string;
    targetPrice?: string;
    moq?: string;
    requirementNotes?: string;
    notes?: string;
    alternateContacts?: { name: string; email: string; title: string; roleCategory: string }[];
    lastContactAt: string | null;
    status: string;
    quotations?: { id: string; quotationNo: string; status: string; totalAmount: number; currency: string; createdAt: string }[];
    recentLetters?: { id: string; subject: string; status: string; at: string; step: number | null; channel: 'mock' | 'smtp'; isAutomation: boolean }[];
    recentFollowUps?: { id: string; method: string; result: string; content: string; followUpAt: string; nextFollowUpAt: string | null }[];
    latestAnalysis?: SalesWorkAnalysisSnapshot | null;
  };
  automation: { id: string; status: string; at: string; step: number | null; channel: 'mock' | 'smtp' }[];
}
