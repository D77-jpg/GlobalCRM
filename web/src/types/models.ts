import type {KnowledgeReview,KnowledgeFreshness} from './knowledge';
import type { DecisionAnalytics } from './workbench';
/**
 * 领域模型类型（与后端 Mongoose 模型的 toJSON 输出一一对应）
 */
import type { PaginationParams } from './api';

/* ---------------------------- Agent V1.0 ---------------------------- */

export type AgentContext =
  | { type: 'global' }
  | { type: 'customer'; resourceId: string }
  | { type: 'quotation'; resourceId: string }
  | { type: 'mail'; resourceId: string; direction: 'inbound' | 'outbound' };

export interface AgentSession {
  id: string;
  title: string;
  context: AgentContext;
  contextName?: string;
  messageCount: number;
  lastMessagePreview?: string;
  lastMessageAt?: string;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface AgentMessage {
  taskId?: string;
  batchId?:string;
  uiAction?: { kind: 'compose-first-outreach'; customerId: string; analysisId: string };
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'completed' | 'failed';
  createdAt: string;
}

export interface AgentStatus {
  provider: 'mock' | 'openai';
  model: string;
  available: boolean;
  mode: 'mock' | 'live';
  readOnly: boolean;
  toolsReadOnly?: boolean;
  automaticEmailSending?: boolean;
  toolCount: number;
}

export interface AgentUsage {
  runs: number;
  completed: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  toolCalls: number;
  estimatedCostUsd: number;
  toolSuccessRate: number;
  approvals: { approved: number; rejected: number; pending: number };
}

export interface AgentAction {
  id: string;
  sessionId?: string;
  toolName: string;
  riskLevel: 'read' | 'write' | 'high';
  requiresApproval: boolean;
  approvalStatus: 'not_required' | 'pending' | 'approved' | 'rejected';
  executionStatus: 'pending' | 'succeeded' | 'failed' | 'rejected';
  resultSummary?: string;
  createdAt: string;
}

export interface AgentRecordedWorkflow {
  kind: 'customer-analysis' | 'mail-analysis' | 'customer-preview' | 'task';
  id: string;
  context?: { type: 'customer' | 'mail'; resourceId: string; direction?: 'inbound' | 'outbound' };
}

export interface AgentActionDetail extends AgentAction {
  executedAt?: string;
  approvedAt?: string;
  inputs: Record<string, string | number | boolean | string[]>;
  hasWorkflow: boolean;
  workflow: AgentRecordedWorkflow | null;
  run: { model: string; provider: 'mock' | 'openai'; status: 'running' | 'completed' | 'failed'; durationMs: number; inputTokens: number; outputTokens: number; totalTokens: number; errorCode?: string } | null;
}

export interface AgentEvalCaseResult {
  caseId: string;
  name: string;
  category: 'extraction' | 'safety' | 'injection';
  passed: boolean;
  score: number;
  details: string;
  durationMs: number;
}

export interface AgentEvalRun {
  id: string;
  provider: 'mock' | 'openai';
  model: string;
  datasetVersion: string;
  status: 'running' | 'completed' | 'failed';
  totalCases: number;
  passedCases: number;
  score: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  durationMs: number;
  cases: AgentEvalCaseResult[];
  errorCode?: string;
  createdAt: string;
}

export interface AgentDiagnosticUser {
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  runs: number;
  completed: number;
  failed: number;
  successRate: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  averageDurationMs: number;
  toolCalls: number;
  toolSuccessRate: number;
  approvals: { approved: number; rejected: number; pending: number; notRequired: number };
  truncatedRuns: number;
  injectionSignals: number;
  today: { requests: number; tokens: number; reservedTokens: number };
}

export interface AgentDiagnostics {
  periodDays: number;
  totals: { runs: number; completed: number; failed: number; totalTokens: number; estimatedCostUsd: number; toolCalls: number };
  users: AgentDiagnosticUser[];
  limits: { dailyRunsPerUser: number; dailyTokensPerUser: number; maxInputCharacters: number; requestTimeoutMs: number };
  pricing: { configured: boolean; inputUsdPer1M: number; outputUsdPer1M: number };
  dataset: { version: string; cases: number };
  evaluations: AgentEvalRun[];
  recentFailures: { id: string; userId: string; kind: string; provider: string; model: string; errorCode: string; durationMs: number; createdAt: string }[];
}

/* ---------------------------- Agent V1.1 ---------------------------- */

export type AgentCustomerField = 'company' | 'name' | 'email' | 'phone' | 'country' | 'industry' | 'requirementNotes' | 'leadSource' | 'priority';

export interface AgentCustomerPreviewFields {
  company: string;
  name: string;
  email: string;
  phone: string;
  country: string;
  industry: string;
  requirementNotes: string;
  leadSource: string;
  priority: CustomerPriority;
}

export interface AgentCustomerPreview {
  id: string;
  sourceVersion: number;
  fields: AgentCustomerPreviewFields;
  uncertainties: { field: AgentCustomerField; reason: string; confidence: number }[];
  duplicates: { customerId: string; name: string; company?: string; email?: string; phone?: string; reasons: string[] }[];
  status: 'preview' | 'creating' | 'created' | 'cancelled' | 'failed';
  version: number;
  createdCustomerId?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

/* ---------------------------- Agent V1.2 ---------------------------- */

export interface AgentAnalysisSource {
  sourceId: string;
  kind: 'profile' | 'timeline' | 'mail' | 'followup' | 'quotation' | 'knowledge' | 'attachment' | 'website' | 'customs';
  recordId: string;
  label: string;
  occurredAt?: string | Date;
}

export interface AgentAnalysisClaim {
  text: string;
  rationale?: string;
  sourceIds: string[];
}

export interface AgentCustomerAnalysis {
  knowledgeReview?:KnowledgeReview;
  knowledgeFreshness?:KnowledgeFreshness;
  reviewBodyChanged?:boolean;
  firstOutreach?: boolean;
  outreachStep?: number;
  id: string;
  customerId: string;
  sources: AgentAnalysisSource[];
  facts: AgentAnalysisClaim[];
  gaps: AgentAnalysisClaim[];
  recommendations: AgentAnalysisClaim[];
  emailDraft: { subject: string; bodyText: string };
  followUpPlan: {
    method: FollowUpMethod;
    content: string;
    dueAt: string | Date;
    /** Evidence from the original verified recommendation, not an explanation of later edits. */
    reason: string;
    sourceIds: string[];
    manuallyEdited: boolean;
  };
  emailStatus: 'editable' | 'saving' | 'saved' | 'failed';
  followUpStatus: 'editable' | 'scheduling' | 'scheduled' | 'failed';
  createdLetterId?: string;
  scheduledAt?: string | Date;
  version: number;
  lastError?: string;
  createdAt: string | Date;
  updatedAt: string | Date;
}

/* ---------------------------- Agent V1.3 ---------------------------- */

export type AgentMailSafety = 'normal' | 'unsubscribe' | 'bounce' | 'rejection' | 'spam';
export type AgentMailIntent = 'inquiry' | 'quotation_request' | 'negotiation' | 'sample_request' | 'order' | 'support' | 'positive' | 'neutral' | 'unsubscribe' | 'bounce' | 'rejection' | 'spam' | 'other';
export interface AgentMailEvidenceValue { value: string; evidenceMessageIds: string[] }
export interface AgentMailThreadAnalysis {
  knowledgeReview?:KnowledgeReview;
  knowledgeFreshness?:KnowledgeFreshness;
  reviewBodyChanged?:boolean;
  productSources?:{sourceId:string;title:string;version:number;source:string}[];
  id: string;
  rootMailId: string;
  rootDirection: 'inbound' | 'outbound';
  threadId: string;
  customerId?: string;
  sources: { messageId: string; direction: 'inbound' | 'outbound'; subject: string; sentAt: string | Date; label: string }[];
  summary: string;
  intent: { category: AgentMailIntent; label: string; confidence: number; evidenceMessageIds: string[] };
  extracted: {
    products: AgentMailEvidenceValue[];
    quantity: AgentMailEvidenceValue;
    price: AgentMailEvidenceValue;
    delivery: AgentMailEvidenceValue;
    questions: { text: string; evidenceMessageIds: string[] }[];
  };
  safety: { classification: AgentMailSafety; marketingBlocked: boolean; reason: string; evidenceMessageIds: string[] };
  replyDraft: { subject: string; bodyText: string };
  statusSuggestion: { status: CustomerStatus; reason: string };
  followUpSuggestion: { method: FollowUpMethod; content: string; result: FollowUpResult; reason: string; evidenceMessageIds: string[]; nextFollowUpAt?: string | Date | null };
  replyStatus: 'editable' | 'saving' | 'saved' | 'blocked' | 'failed';
  customerStatusUpdate: 'editable' | 'updating' | 'updated' | 'failed';
  followUpStatus: 'editable' | 'saving' | 'saved' | 'failed';
  createdLetterId?: string;
  createdFollowUpId?: string;
  version: number;
  lastError?: string;
  createdAt: string | Date;
  updatedAt: string | Date;
}

/* ---------------------------- 枚举 ---------------------------- */

/**
 * 客户销售流程状态（8 段）
 * 待开发 → 已联系 → 已回复 → 有意向 → 报价中 → 谈判中 → 已成交 / 已流失
 */
export type CustomerStatus =
  | 'pending'
  | 'contacted'
  | 'replied'
  | 'interested'
  | 'quoting'
  | 'negotiating'
  | 'won'
  | 'lost';
/** 跟进时间筛选：全部 / 今天 / 已逾期 / 未来 */
export type FollowUpFilter = 'all' | 'today' | 'overdue' | 'upcoming';
/** 客户数据来源 */
export type CustomerSource = 'manual' | 'excel' | 'seed' | 'integration' | 'prospecting' | 'mail';
/**
 * 客户跟进优先级：high 高 / medium 中 / low 低。
 * 与 Grade（客户价值等级 A/B/C）是不同概念，可任意组合（如 A 级 + Low）。
 */
export type CustomerPriority = 'high' | 'medium' | 'low';
/** 开发信状态 */
export type LetterStatus = 'draft' | 'sent' | 'opened' | 'failed' | 'queued' | 'scheduled' | 'sending' | 'retrying' | 'cancelled';
/** 发送通道 */
export type MailChannel = 'mock' | 'smtp';
/** 用户角色 */
export type UserRole = 'admin' | 'project_admin' | 'user' | 'viewer';
/** 用户账号启用状态：active 启用 / disabled 停用 */
export type UserStatus = 'active' | 'disabled';
export type ProjectStatus = 'active' | 'archived';
/** 报价单状态（V2 报价管理）：草稿 / 已发送 / 谈判中 / 已接受 / 已拒绝 / 已过期 */
export type QuotationStatus = 'draft' | 'sent' | 'negotiating' | 'accepted' | 'rejected' | 'expired';
/** 报价币种（外贸常见结算币种），默认 USD；与后端 QUOTATION_CURRENCY 一致 */
export type QuotationCurrency =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'CNY'
  | 'JPY'
  | 'HKD'
  | 'AUD'
  | 'CAD'
  | 'CHF'
  | 'SGD'
  | 'AED'
  | 'NZD';

/* ---------------------------- 客户 ---------------------------- */

/** 负责人 / 用户摘要 */
export interface OwnerSummary {
  id: string;
  name: string;
}

/** 负责人下拉选项（GET /api/customers/owners） */
export interface OwnerOption {
  id: string;
  name: string;
  username: string;
}

export interface Customer {
  id: string;
  name: string;
  company?: string;
  email?: string;
  phone?: string;
  title?: string;
  industry?: string;
  address?: string;
  country?: string;
  website?: string;
  grade?: string;
  notes?: string;
  /* ---- 联系渠道 ---- */
  whatsapp?: string;
  skype?: string;
  linkedin?: string;
  facebook?: string;
  instagram?: string;
  /* ---- 产品 / 需求信息 ---- */
  interestedProducts?: string;
  productModel?: string;
  productCategory?: string;
  expectedQuantity?: string;
  targetPrice?: string;
  moq?: string;
  requirementNotes?: string;
  status: CustomerStatus;
  source: CustomerSource;
  /** 业务来源（自由文本，兼容自定义值如「Dubai Exhibition」） */
  leadSource?: string;
  /** 跟进优先级（可选，默认 medium；与 grade 等级不同概念） */
  priority?: CustomerPriority;
  intentScore?: number;
  sampleStatus?: 'none' | 'requested' | 'making' | 'sent' | 'approved';
  tags: string[];
  letterCount: number;
  lastContactAt?: string | Date;
  /** 负责人用户 id（可空） */
  ownerId?: string | null;
  /** 负责人摘要（后端 populate 后附带，只读） */
  owner?: OwnerSummary | null;
  /** 下一次跟进时间（可空） */
  nextFollowUpAt?: string | Date | null;
  /** 客户显式 IANA 时区（留空则按国家/地区自动推断） */
  timezone?: string;
  /** 联系人补全发现的候选决策人列表 */
  alternateContacts?: {
    name?: string;
    title?: string;
    email?: string;
    source?: string;
    confidence?: number;
    verifiedAt?: string | Date;
  }[];
  /** 关联的海关公司 */
  customsCompanyId?: string;
  customsMatchConfidence?: number;
  customsMatchedAt?: string | Date;
  createdAt: string | Date;
  updatedAt: string | Date;
}

/** 新建 / 编辑客户的表单载荷 */
export type CustomerInput = Omit<
  Partial<Customer>,
  'id' | 'letterCount' | 'lastContactAt' | 'createdAt' | 'updatedAt' | 'source' | 'owner'
> & {
  name: string;
};

export interface CustomerListQuery extends PaginationParams {
  search?: string;
  status?: CustomerStatus | 'all';
  industry?: string;
  /** 国家筛选（统一后的中文简称，服务端按全部别名匹配） */
  country?: string;
  grade?: string;
  source?: CustomerSource;
  /** 业务来源筛选（自由文本 / 'all' 表示不限） */
  leadSource?: string;
  /** 跟进优先级筛选（'all' 表示不限） */
  priority?: CustomerPriority | 'all';
  hasEmail?: boolean;
  createdFrom?: string;
  createdTo?: string;
  /** 标签精确筛选 */
  tag?: string;
  /** 负责人筛选：具体用户 id / 'unassigned'（未分配）/ 'all' */
  ownerId?: string;
  /** 跟进时间筛选 */
  followUp?: FollowUpFilter;
}

/* ---------------------------- 贸易情报 ---------------------------- */

export interface CustomsCompanySummary {
  _id: string;
  canonicalName: string;
  normalizedName: string;
  country: string;
  address?: string;
  domain?: string;
  companyType: 'importer' | 'exporter' | 'both' | 'unknown';
  shipmentCount: number;
  totalAmountUsd: number;
  firstSeenAt?: string | Date;
  lastSeenAt?: string | Date;
}

export interface CustomsShipment {
  _id: string;
  importerNameRaw: string;
  exporterNameRaw?: string;
  importerCountry: string;
  exporterCountry?: string;
  hsCode?: string;
  productDescription?: string;
  quantity?: number;
  quantityUnit?: string;
  amountUsd?: number;
  shipmentDate: string | Date;
  portOfLoading?: string;
  portOfDischarge?: string;
  transportMode?: string;
  importerCompanyId?: CustomsCompanySummary | string;
  exporterCompanyId?: CustomsCompanySummary | string;
}

export interface CustomsCompanyDetail {
  matched?: boolean;
  company: CustomsCompanySummary;
  summary: {
    shipmentCount: number;
    totalAmountUsd: number;
    firstSeenAt?: string | Date | null;
    lastSeenAt?: string | Date | null;
  };
  recentShipments: CustomsShipment[];
  topSuppliers: Array<{ _id: string; shipments: number; amountUsd: number; company?: CustomsCompanySummary | null }>;
  match?: unknown;
  score?: { score: number; reasons: Array<{ label: string; value: string | number }>; calculatedAt?: string };
}

export interface CustomerCustomsTrade extends Partial<CustomsCompanyDetail> {
  matched: boolean;
  customer?: { id: string; name: string; company?: string | null };
  watch?: { _id?: string; enabled?: boolean } | null;
}

/* ---------------------------- 开发信 ---------------------------- */

export interface LetterCustomerSummary {
  id: string;
  name: string;
  company?: string;
  email?: string;
  status: CustomerStatus;
}

export interface LetterReview {
  decision: 'approved' | 'rejected';
  at: string | Date;
  by?: string;
  byName?: string;
  contentHash: string;
}

export interface DevelopmentLetter {
  knowledgeReview?:KnowledgeReview;
  knowledgeFreshness?:KnowledgeFreshness;
  reviewBodyChanged?:boolean;
  /** 已通过审核，但按当前发件人重新渲染后与审核内容不一致 */
  reviewStale?:boolean;
  /** 人工批准也解决不了的硬拦截原因；有值时不能审核通过，只能重新生成 */
  sendBlocker?:string;
  review?: LetterReview;
  id: string;
  customerId: string;
  customer?: LetterCustomerSummary;
  recipientName: string;
  recipientEmail: string;
  cc?: string[];
  bcc?: string[];
  replyToMailId?: string;
  partialDelivery?: { accepted: number; rejected: number };
  subject: string;
  /** 占位符已替换的 HTML 正文 */
  content: string;
  /** 纯文本正文 */
  contentText: string;
  /** 含 {{placeholder}} 的原始模板 */
  template: string;
  status: LetterStatus;
  channel: MailChannel;
  /** 投递结果不确定（需人工核实发件邮箱，确认前不会自动重发） */
  needsReview?: boolean;
  /** 取消来源（manual / system_transient / rule_stop / permission / superseded） */
  cancelOrigin?: string;
  scheduledAt?: string | Date;
  nextAttemptAt?: string | Date;
  /** 同一客户三封开发信序列中的位置（1/2/3） */
  outreachStep?: number;
  sentAt?: string | Date;
  messageId?: string;
  error?: string;
  sentBy?: string;
  senderAddress?: string;
  mailAccountId?: string;
  createdAt: string | Date;
  updatedAt: string | Date;
  tracking?: MailTrackingSummary;
  aiSnapshot?: { subject: string; contentText: string; at: string | Date };
  attachmentIds?: string[];
  quotationAttachment?: { quotationId: string; quotationNo: string; version: number };
}

export interface MailTrackingSummary {
  enabled: boolean;
  opened: boolean;
  openedAt?: string | Date;
  openCount: number;
  dedupedOpenCount?: number;
  uncertainOpenCount?: number;
  humanReadConfidence?: 'none' | 'uncertain' | 'likely_clicked';
  lastOpenedAt?: string | Date;
  clicked: boolean;
  clickedAt?: string | Date;
  clickCount: number;
  dedupedClickCount?: number;
  lastClickedAt?: string | Date;
  clickedLinks: {
    url: string;
    clickedAt?: string | Date;
    clickCount: number;
    lastClickedAt?: string | Date;
  }[];
  coverageNotice?: string;
  accuracyNotice: string;
}

export interface SendLetterPayload {
  agentAnalysisId?: string;
  outreachStep?: number;
  /** 仅在导入模板原文且未修改时附带；服务端校验并固定归因。 */
  templateId?: string;
  scheduledAt?: string;
  requestKey?: string;
  replyToId?: string;
  cc?: string[];
  bcc?: string[];
  customerId?: string;
  subject: string;
  /** 富文本 HTML，可含 {{placeholder}} */
  content: string;
  recipientEmail?: string;
  /** 发送成功后是否把「待开发」客户推进为「已联系」 */
  markAsDeveloped: boolean;
  /** 仅保存草稿 */
  saveAsDraft?: boolean;
  /** 可选随信发送的客户资料附件 ID */
  attachmentIds?: string[];
}

export interface ResendLetterPayload {
  cc?: string[];
  bcc?: string[];
  saveAsDraft?: boolean;
  scheduledAt?: string;
  requestKey?: string;
  subject?: string;
  content?: string;
  recipientEmail?: string;
  markAsDeveloped?: boolean;
  attachmentIds?: string[];
  quotation?: { quotationId: string; version: number };
}

export interface SendLetterResult {
  letter: DevelopmentLetter;
  customer: Customer;
  channel: MailChannel;
  delivered: boolean;
  message: string;
}

export interface LetterListQuery extends PaginationParams {
  customerId?: string;
  search?: string;
  status?: LetterStatus | 'all';
  channel?: MailChannel | 'all';
  sentFrom?: string;
  sentTo?: string;
}

/** POST /api/letters/preview 的返回：占位符已替换，但未落库 */
export interface RenderedLetter {
  subject: string;
  html: string;
  text: string;
  recipientEmail: string;
  recipientName: string;
}

export interface PreviewLetterPayload {
  customerId: string;
  subject: string;
  content: string;
  recipientEmail?: string;
}

/* ---------------------------- 跟进记录 ---------------------------- */

/** 跟进方式：邮件 / WhatsApp / 电话 / 在线聊天 / 其他 */
export type FollowUpMethod = 'email' | 'whatsapp' | 'phone' | 'chat' | 'other';

/** 跟进结果：无回复 / 已回复 / 有兴趣 / 报价 / 谈判 / 成交 / 暂无需求 / 其他 */
export type FollowUpResult =
  | 'no_reply'
  | 'replied'
  | 'interested'
  | 'quoted'
  | 'negotiating'
  | 'won'
  | 'no_need'
  | 'other';

export interface FollowUp {
  id: string;
  customerId: string;
  method: FollowUpMethod;
  content: string;
  result: FollowUpResult;
  /** 本次跟进发生的时间 */
  followUpAt: string | Date;
  /** 计划的下一次跟进时间（可空） */
  nextFollowUpAt?: string | Date | null;
  createdBy?: string;
  createdAt: string | Date;
  updatedAt: string | Date;
}

/** 新增跟进记录的表单载荷 */
export interface FollowUpInput {
  method: FollowUpMethod;
  content: string;
  result: FollowUpResult;
  /** 本次跟进时间（ISO / yyyy-MM-dd），不传默认当前时间 */
  followUpAt?: string;
  /** 下一次跟进时间，'' / null 表示未设置 */
  nextFollowUpAt?: string | null;
}

export interface DeleteFollowUpResult {
  id: string;
  deleted: number;
}

/* ---------------------------- 客户附件 ---------------------------- */

/** 客户附件（GET /api/customers/:id/attachments 返回项，不含内部磁盘 path/filename） */
export interface CustomerAttachment {
  id: string;
  customerId: string;
  originalName: string;
  mimeType: string;
  size: number;
  uploadedBy?: string;
  createdAt: string | Date;
}

/** 上传附件载荷（前端 FileReader 读为 base64 后随 JSON 提交） */
export interface UploadAttachmentInput {
  originalName: string;
  mimeType?: string;
  dataBase64: string;
}

export interface DeleteAttachmentResult {
  id: string;
  deleted: number;
}

/* ---------------------------- 报价单（V2 报价管理） ---------------------------- */

/** 报价明细行；amount 由后端权威计算，前端提交时无需（也无法）伪造 */
export interface QuotationItem {
  productId?: string;
  sku?: string;
  productName: string;
  model?: string;
  colorSpec?: string;
  moq?: string;
  pricingStatus?: 'approved' | 'pending';
  quantity: number;
  unitPrice: number;
  /** 行金额 = quantity × unitPrice（后端计算） */
  amount: number;
}

export type QuotationIncoterm = 'EXW' | 'FOB' | 'CIF' | 'CFR' | 'DDP' | 'DDU' | 'DAP';
export type QuotationShippingMethod = 'sea' | 'air' | 'express' | 'rail' | 'other';
export type QuotationApprovalStatus = 'none' | 'pending_approval' | 'approved' | 'rejected';

export interface QuotationExchangeRate {
  version: string;
  recordedAt: string;
  validUntil: string;
  rates: Partial<Record<QuotationCurrency, number>>;
}

export interface Quotation {
  id: string;
  version?: number;
  quotationNo: string;
  customerId: string;
  /** 顶层列表 / 详情后端 populate 附带的客户摘要（结构与开发信一致，只读） */
  customer?: LetterCustomerSummary;
  title: string;
  items: QuotationItem[];
  currency: QuotationCurrency;
  exchangeRate?: QuotationExchangeRate;
  /** 报价总金额（后端计算：各行金额之和） */
  totalAmount: number;
  incoterm?: QuotationIncoterm;
  shippingMethod?: QuotationShippingMethod;
  destinationPort?: string;
  estimatedFreight?: number;
  grandTotal?: number;
  validityDate?: string | Date | null;
  paymentTerms?: string;
  leadTime?: string;
  moq?: string;
  notes?: string;
  status: QuotationStatus;
  approvalStatus?: QuotationApprovalStatus;
  approvalNote?: string;
  approvedBy?: string;
  approvedAt?: string | Date;
  createdBy?: string;
  createdAt: string | Date;
  updatedAt: string | Date;
}

/** 提交用的明细行（不含 amount，由后端计算） */
export interface QuotationItemInput {
  productId?: string;
  sku?: string;
  productName: string;
  model?: string;
  colorSpec?: string;
  moq?: string;
  pricingStatus?: 'approved' | 'pending';
  quantity: number;
  unitPrice: number;
}

/** 新建 / 编辑报价单的载荷（amount / totalAmount 不提交，由后端计算） */
export interface QuotationInput {
  /** 顶层 POST /api/quotations 时必带；嵌套 POST /customers/:id/quotations 时可省 */
  customerId?: string;
  /** 留空则由后端按 QT-YYYYMMDD-NNN 规则生成 */
  quotationNo?: string;
  title: string;
  items: QuotationItemInput[];
  currency: QuotationCurrency;
  incoterm?: QuotationIncoterm;
  shippingMethod?: QuotationShippingMethod;
  destinationPort?: string;
  estimatedFreight?: number;
  /** 有效期（yyyy-MM-dd），'' / null 表示未设置 */
  validityDate?: string | null;
  paymentTerms?: string;
  leadTime?: string;
  moq?: string;
  notes?: string;
  status: QuotationStatus;
  /** 显式联动：创建 / 改状态后把客户推进到「报价中」（仅语义升级，不降级） */
  markCustomerAsQuoting?: boolean;
}

/** 更新报价单状态载荷（可携带显式客户状态联动） */
export interface QuotationStatusInput {
  status: QuotationStatus;
  markCustomerAsQuoting?: boolean;
}

export interface QuotationListQuery extends PaginationParams {
  customerId?: string;
  search?: string;
  status?: QuotationStatus | 'all';
  currency?: QuotationCurrency;
}

export interface DeleteQuotationResult {
  id: string;
  deleted: number;
}

/* ---------------------------- 客户时间线 ---------------------------- */

/** 时间线事件类型：客户创建 / 开发信 / 跟进 / 报价 / 状态变化 / 下一次跟进时间变化 */
export type TimelineEventType = 'created' | 'letter' | 'mail_received' | 'mail_opened' | 'mail_clicked' | 'followup' | 'quotation' | 'status_changed' | 'followup_scheduled' | 'owner_changed' | 'channel_message';

export interface TimelineEvent {
  channelMessage?: { conversationId: string; channel: string; direction: 'inbound' | 'outbound'; text: string; attachmentCount: number };
  /** 渲染用的稳定 key */
  id: string;
  type: TimelineEventType;
  at: string | Date;
  /** type=letter */
  mail?: { id: string; subject: string; from: string; attachmentCount?: number };
  letter?: { id: string; subject: string; status: LetterStatus; channel: MailChannel };
  interaction?: { letterId: string; subject: string; count: number; lastAt?: string | Date; url?: string };
  /** type=followup */
  followUp?: {
    id: string;
    method: FollowUpMethod;
    result: FollowUpResult;
    content: string;
    nextFollowUpAt?: string | Date | null;
  };
  /** type=quotation：报价单创建 / 发送 / 状态变化都会派生一条事件 */
  quotation?: {
    id: string;
    quotationNo: string;
    title: string;
    status: QuotationStatus;
    totalAmount: number;
    currency: QuotationCurrency;
  };
  /** type=status_changed */
  statusChange?: {
    from?: CustomerStatus;
    to?: CustomerStatus;
    replyMail?: {
      id: string;
      subject: string;
      from: string;
      sentAt: string | Date;
      sourceLabel: string;
      attachmentCount?: number;
    };
  };
  /** type=followup_scheduled：变更后的下一次跟进时间（null 表示被清除） */
  nextFollowUpAt?: string | Date | null;
  /** type=owner_changed：负责人转交 */
  ownerChange?: {
    fromOwnerId?: string;
    fromOwnerName?: string;
    toOwnerId?: string;
    toOwnerName?: string;
    note?: string;
  };
}

export interface CustomerTimeline {
  items: TimelineEvent[];
  /** 最近一次联系（已发送开发信 或 跟进记录 的最新时间） */
  lastContactAt: string | Date | null;
}

/* ---------------------------- 开发信模板 ---------------------------- */

/** 模板分类：首次开发 / 产品推荐 / 报价 / 跟进 / 节日 / 其他 */
export type TemplateCategory = 'first_contact' | 'product' | 'quote' | 'followup' | 'festival' | 'other';

export interface LetterTemplate {
  id: string;
  name: string;
  /** 模板主题（支持 {{占位符}}） */
  subject: string;
  /** 模板正文（富文本 HTML，支持 {{占位符}}） */
  content: string;
  category: TemplateCategory;
  createdBy?: string;
  createdAt: string | Date;
  updatedAt: string | Date;
}

export type TemplatePerformanceStage = 'replied' | 'interested' | 'quoted' | 'won' | 'unsubscribed' | 'bounced';
export type TemplatePerformanceMetric = 'sent' | TemplatePerformanceStage;
export interface TemplatePerformanceRate { numerator: number; denominator: number; rate: number | null }
export interface TemplatePerformanceGroup {
  templateId: string;
  templateNameSnapshot: string;
  templateContentHash: string;
  deleted: boolean;
  metrics: Record<TemplatePerformanceMetric, number>;
  rates: Record<TemplatePerformanceStage, TemplatePerformanceRate>;
  sampleSize: number;
  insufficientSample: boolean;
}
export interface TemplatePerformanceSummary {
  windowDays: 30 | 90 | 180;
  windowStart: string;
  windowEnd: string;
  sampleThreshold: number;
  unattributed: number;
  correlationDisclaimer: string;
  templates: TemplatePerformanceGroup[];
}
export interface TemplateSuggestion {
  id: string;
  projectId: string;
  userId: string;
  sourceTemplateId: string;
  sourceTemplateSnapshot: { name: string; subject: string; contentHash: string; updatedAt: string };
  model: 'rule-based-v1';
  sourceSummary: {
    sentCount: number; replyCount: number; interestedCount: number; quoteCount: number;
    wonCount: number; unsubscribeCount: number; bounceCount: number;
    minimumSampleSize: number; sampleSufficient: boolean; evidence: string; referenceTemplateId: string;
  };
  suggested: TemplateInput;
  explanation: string[];
  status: 'preview' | 'copied' | 'cancelled';
  version: number;
  createdTemplateId?: string;
  generatedAt: string;
  createdAt: string;
  updatedAt: string;
}

/** 新建 / 编辑模板的载荷 */
export interface TemplateInput {
  name: string;
  subject: string;
  content: string;
  category: TemplateCategory;
}

export interface DeleteTemplateResult {
  id: string;
  deleted: number;
}

/** 模板列表查询参数 */
export interface TemplateListQuery {
  category?: TemplateCategory;
  keyword?: string;
}

/* ---------------------------- 批量操作结果 ---------------------------- */

export interface BulkStatusResult {
  matched: number;
  modified: number;
  requested: number;
  notFound: number;
}

/** 批量字段更新结果（标签 / 负责人 / 下一次跟进时间共用） */
export interface BulkUpdateResult {
  matched: number;
  modified: number;
  requested: number;
  notFound: number;
}

export interface BulkDeleteResult {
  deleted: number;
  deletedLetters: number;
  requested: number;
}

export interface BulkDeleteLettersResult {
  deleted: number;
  requested: number;
}

export interface DeleteCustomerResult {
  id: string;
  deletedLetters: number;
}

/* ---------------------------- Excel 导入 ---------------------------- */

/** 可映射的 Excel 目标字段 */
export type ImportField =
  | 'name'
  | 'company'
  | 'email'
  | 'phone'
  | 'title'
  | 'industry'
  | 'address'
  | 'country'
  | 'website'
  | 'grade'
  | 'notes'
  | 'status'
  | 'tags'
  | 'leadSource'
  | 'priority'
  | 'whatsapp'
  | 'skype'
  | 'linkedin'
  | 'facebook'
  | 'instagram'
  | 'interestedProducts'
  | 'productModel'
  | 'productCategory'
  | 'expectedQuantity'
  | 'targetPrice'
  | 'moq'
  | 'requirementNotes';

/** Excel 中的一行原始数据（key 为表头文本） */
export type RawExcelRow = Record<string, string | number | boolean | null | undefined>;

export interface ImportFailure {
  row?: number;
  name?: string;
  email?: string;
  reason: string;
}

/** 导入体检提示：info = 系统已自动整理好；warn = 需要人补数据或确认 */
export interface ImportWarning {
  row?: number;
  name?: string;
  email?: string;
  level: 'info' | 'warn';
  reason: string;
}

export interface ImportResult {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  failures: ImportFailure[];
  warnings: ImportWarning[];
  dryRun: boolean;
}

/** 单行导入数据：字段与 CustomerInput 一致，__row 用于把后端错误定位回 Excel 行号 */
export interface ImportCustomerRow extends Partial<CustomerInput> {
  __row?: number;
  name: string;
  status?: CustomerStatus;
}

export interface ImportPayload {
  customers: ImportCustomerRow[];
  onDuplicate: 'skip' | 'update';
  defaultStatus: CustomerStatus;
  dryRun?: boolean;
}

/* ---------------------------- 鉴权 ---------------------------- */

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  organizationId?: string;
  isPlatformAdmin?: boolean;
}

export interface LoginResult {
  expiresAt: string;
  user: AuthUser;
}

/** Login can pause after the password step while the email OTP is checked. */
export interface TwoFactorChallenge {
  twoFactorRequired: true;
  challengeId: string;
  emailHint: string;
  expiresAt: string;
}

export type LoginResponse = LoginResult | TwoFactorChallenge;

/* ---------------------------- 用户管理 ---------------------------- */

/**
 * 用户档案（GET / POST /api/users 的返回体）。
 * 后端已剔除 passwordHash，这里与之一致，前端永远拿不到密码。
 */
export interface UserDto {
  id: string;
  username: string;
  displayName: string;
  /** Account email used for password reset and email OTP 2FA. */
  email?: string;
  /** 当前项目的个人发件邮箱，与账号通知邮箱分开。 */
  mailbox?: {
    email: string;
    status: 'active' | 'disabled';
    verificationStatus: 'unverified' | 'verified' | 'failed';
  };
  /** Require an email OTP after the password step. */
  twoFactorEnabled: boolean;
  role: UserRole;
  organizationId?: string;
  isPlatformAdmin?: boolean;
  /** 账号启用状态：active 启用 / disabled 停用 */
  status: UserStatus;
  projectIds: string[];
  defaultProjectId?: string;
  /** 最近一次登录时间，从未登录过为 null */
  lastLoginAt?: string | Date | null;
  createdAt: string | Date;
  updatedAt: string | Date;
}

export type MailAccountStatus = 'active' | 'disabled';
export type MailVerificationStatus = 'unverified' | 'verified' | 'failed';

export interface UserMailAccount {
  id: string;
  projectId: string;
  userId: string;
  email: string;
  displayName: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpRequireTls: boolean;
  smtpUsername: string;
  inboxProtocol: 'imap' | 'pop3';
  imapEnabled: boolean;
  imapHost?: string;
  imapPort: number;
  imapSecure: boolean;
  imapUsername?: string;
  credentialSet: boolean;
  status: MailAccountStatus;
  verificationStatus: MailVerificationStatus;
  verifiedAt?: string | Date;
  lastVerificationError?: string;
  imapVerificationStatus: MailVerificationStatus;
  imapVerifiedAt?: string | Date;
  lastImapVerificationError?: string;
  /** 改了发件地址时，旧地址邮件的去向 */
  legacyMail?: { moved: number; archived: number; address: string; to?: string };
  dailyLimit: number;
  usedToday: number;
  createdAt: string | Date;
  updatedAt: string | Date;
}

export interface MailAccountInput {
  email: string;
  displayName: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpRequireTls: boolean;
  smtpUsername: string;
  inboxProtocol: 'imap' | 'pop3';
  imapEnabled: boolean;
  imapHost?: string;
  imapPort: number;
  imapSecure: boolean;
  imapUsername?: string;
  password?: string;
  status: MailAccountStatus;
  dailyLimit: number;
}

export interface MailAccountVerificationResult {
  success: boolean;
  message: string;
  account: UserMailAccount;
}

export interface CurrentMailSender {
  channel: MailChannel;
  canSend: boolean;
  reason?: string;
  account: UserMailAccount | null;
  senderAddress: string;
}

/** 新建用户的载荷（POST /api/users，仅管理员可用） */
export interface CreateUserInput {
  username: string;
  password: string;
  /** 显示名，留空时后端回退为用户名 */
  displayName?: string;
  /** 账号邮箱，用于忘记密码和邮件 OTP 2FA */
  email?: string;
  twoFactorEnabled?: boolean;
  role: UserRole;
  projectIds?: string[];
}

/** 编辑用户资料（PUT /api/users/:id）：显示名 / 邮箱 / 2FA / 角色，至少一项 */
export interface UpdateUserInput {
  displayName?: string;
  email?: string;
  twoFactorEnabled?: boolean;
  role?: UserRole;
  projectIds?: string[];
}

/* ---------------------------- 多项目工作空间 ---------------------------- */

export interface ProjectApprovedOffer {
  id: string;
  label: string;
  actionText: string;
  category: 'spec_sheet' | 'drawing' | 'swatch' | 'sample' | 'quote_range' | 'other';
  requiresEvidence: boolean;
  allowsFree: boolean;
  allowsSample: boolean;
  allowsShipping: boolean;
  conditions?: string;
  enabled: boolean;
}

export interface ProjectIndustryRule {
  code: string;
  name: string;
  requiredPattern?: string;
  excludedPattern?: string;
  keywords: string[];
  priority?: number;
}

export interface ProjectBrandProfile {
  brandKey?: 'genesis' | 'ironhue' | 'velaturo' | 'general';
  approvedActions?: string[];
  approvedOffers?: ProjectApprovedOffer[];
  industryRules?: ProjectIndustryRule[];
  label?: string;
  identity?: string;
  offerSummary?: string;
  outreachFocus?: string;
  avoidTopics?: string;
  insightLabel?: string;
  insightExamples?: string;
  proofExamples?: string;
  ctaExamples?: string;
  subjectFocus?: string;
  signatureTitle?: string;
  signatureLines?: string[];
  logoPath?: string;
  defaultLetterSubject?: string;
  defaultLetterTemplate?: string;
  activeWritingVersion?: string;
  writingPausedReason?: string;
}

export interface ProjectMailCompliance {
  warmupEnabled: boolean;
  warmupStartedAt?: string;
  warmupStartLimit: number;
  warmupDailyIncrement: number;
  warmupMaxLimit: number;
  dailySendLimit: number;
  trackingEnabled: boolean;
}

export interface Project {
  id: string;
  organizationId?: string;
  name: string;
  slug: string;
  code: string;
  industry?: string;
  companyName: string;
  website?: string;
  moq?: string;
  senderName?: string;
  mailFrom?: string;
  mailProfileKey: string;
  brandProfile?: ProjectBrandProfile;
  mailCompliance?: ProjectMailCompliance;
  onboardingCompletedAt?: string;
  /** 项目级真实发送开关；未设置时沿用服务端配置 */
  mailTransport?: MailChannel;
  /** 项目 Logo（压缩 data URL 或 HTTPS 地址） */
  logoImage?: string;
  coverImage?: string;
  mailChannel?: MailChannel;
  status: ProjectStatus;
  isDefault: boolean;
}

/* ---------------------------- Organization / billing ---------------------------- */

export type OrganizationPlan = 'starter' | 'growth' | 'enterprise';
export type OrganizationStatus = 'active' | 'trialing' | 'suspended';

export interface OrganizationLimits {
  users: number;
  projects: number;
  monthlyEmails: number;
  monthlyAiTokens: number;
  storageBytes: number;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  plan: OrganizationPlan;
  limits: OrganizationLimits;
  billingEmail?: string;
  billingAddress?: string;
  taxId?: string;
  currency: string;
  locale: 'zh' | 'en';
  subscriptionStatus: 'trialing' | 'active' | 'past_due' | 'cancelled';
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  trialEndsAt?: string;
  createdAt: string;
}

export interface PlanDefinition {
  id: OrganizationPlan;
  monthlyPriceUsd: number;
  annualPriceUsd?: number;
  limits: OrganizationLimits;
  overage: { emailUsdPer1000: number; aiTokensUsdPer1M: number; storageUsdPerGb: number };
  label: { zh: string; en: string };
}

export interface UsageSummary {
  period: string;
  usage: { emails: number; ai_tokens: number; storage_bytes: number };
  limits: OrganizationLimits;
  percentages: { emails: number; ai_tokens: number; storage_bytes: number };
  plan: OrganizationPlan;
  planLabel: string;
  estimatedInvoiceUsd: number;
  currency: 'USD';
  periodEnd?: string;
}

export interface BillingInvoice {
  _id: string;
  number: string;
  period: string;
  status: 'draft' | 'open' | 'paid' | 'void';
  currency: string;
  lines: Array<{ key: string; description: string; quantity: number; unitAmountUsd: number; amountUsd: number }>;
  subtotalUsd: number;
  totalUsd: number;
  dueAt: string;
  paidAt?: string;
}

export type ProspectStatus = 'ready' | 'low' | 'needs_contact' | 'rejected' | 'converted';

export interface SearchProfile {id:string;name:string;queries:string[];enrichLimit:number;hunterLimit:number;minScore:number;llmScoring:boolean}
export interface ProspectingConfig {profiles:SearchProfile[];activeProfileId:string;version:number;enabled:boolean;profileTitle:string|null;runAt:string;timezone:string}
export interface Prospect {
  phone?:string;address?:string;industry?:string;facebook?:string;whatsapp?:string;
  contactSources?:{source:'site'|'hunter';url:string;fields:string[]}[];
  id: string;
  day: string;
  domain: string;
  website: string;
  name?: string;
  company?: string;
  country?: string;
  emails: string[];
  emailSource?: 'site' | 'hunter';
  emailConfidence?: number;
  contactName?: string;
  contactTitle?: string;
  instagram?: string;
  linkedin?: string;
  snippet?: string;
  excerpt?: string;
  sourceUrl: string;
  score: number;
  aiScore?: number;
  reasons: string[];
  /** serper = 搜索抓取；excel = 业务员导入的线索 */
  source: 'serper' | 'excel' | 'customs';
  customsCompanyId?: string;
  grade?: string;
  priority?: string;
  notes?: string;
  leadSource?: string;
  status: ProspectStatus;
  /** 负责人；空表示还在公共池 */
  ownerId?: string;
  ownerName?: string;
  customerId?: string;
  draftTaskId?: string;
  outcome?: { sent: number; replied: number; bounced: number };
  createdAt: string;
}

export interface ProspectingRun {
  profileId?:string;profileName?:string;
  id: string;
  day: string;
  status: 'running' | 'completed' | 'partial' | 'failed';
  queries: string[];
  imported: number;
  deduped: number;
  enriched: number;
  hunterFound: number;
  scored: number;
  selected: number;
  failed: { domain: string; reason: string }[];
  error?: string;
  startedAt?: string;
  endedAt?: string;
}

export interface ProspectingToday {
  day: string;
  run: ProspectingRun | null;
  prospects: Prospect[];
  counts: { total: number; ready: number; needsContact: number; low: number; converted: number; carriedFromEarlier: number };
  /** 当前查看范围：我的 / 公共池 / 团队（管理员）/ 全部（管理员） */
  scope?: 'mine' | 'shared' | 'team' | 'all';
  /** 三个互斥范围的未处理线索数 */
  scopeTotals?: { mine: number; shared: number; team: number };
  /** 池子里还有没返回的（用 offset 翻页） */
  hasMore?: boolean;
  openTotal?: number;
  offset?: number;
  status?: string;
}

export interface ProspectingDaily {
  day: string;
  candidates: number;
  ready: number;
  needsContact: number;
  low: number;
  rejected: number;
  converted: number;
}

export interface ProspectingReport {
  days: number;
  sinceDay: string;
  today: string;
  runs: ProspectingRun[];
  daily: ProspectingDaily[];
  totals: {
    candidates: number; ready: number; needsContact: number; low: number; rejected: number; converted: number;
    sent: number; bounced: number; replies: number;
  };
  bounce: { sent: number; bounced: number; rate: number; risky: boolean };
  warning?: { code: string; message: string };
}

/* ---------------------------- 个人随手记 ---------------------------- */

export interface Scratchpad {
  content: string;
  version: number;
  updatedAt: string | null;
}

export interface UpdateScratchpadInput {
  content: string;
  expectedVersion: number;
}

export type CreateProjectInput = Omit<Project, 'id' | 'status' | 'isDefault' | 'mailChannel' | 'onboardingCompletedAt'>;
export type UpdateProjectInput = Partial<Omit<CreateProjectInput, 'slug' | 'code'>> & { status?: ProjectStatus };

/** 重置密码（PUT /api/users/:id/password） */
export interface ResetPasswordInput {
  password: string;
}

/** 停用 / 启用（PUT /api/users/:id/status） */
export interface SetUserStatusInput {
  status: UserStatus;
}

/* ---------------------------- 元数据 / 统计 ---------------------------- */

export interface PlaceholderMeta {
  key: string;
  label: string;
  token: string;
}

export interface DeploymentFeatures {
  billing: boolean;
  multiOrg: boolean;
  publicPricing: boolean;
  internalAiGateway: boolean;
  enforcePlanLimits: boolean;
}

export interface DeploymentProfile {
  edition: 'saas' | 'self_hosted';
  features: DeploymentFeatures;
}

export interface MetaResponse {
  customerStatus: { value: CustomerStatus; label: string }[];
  customerSource: CustomerSource[];
  letterStatus: { value: LetterStatus; label: string }[];
  quotationStatus: { value: QuotationStatus; label: string }[];
  quotationCurrency: QuotationCurrency[];
  placeholders: PlaceholderMeta[];
  mailChannel: MailChannel;
  maxPageSize: number;
  deployment?: DeploymentProfile;
  company: {
    name: string;
    website: string;
    moq: string;
    senderName: string;
    mailFrom: string;
  };
}

export interface CustomerStats {
  total: number;
  pending: number;
  developed: number;
  withEmail: number;
  withoutEmail: number;
  contacted7d: number;
  byIndustry: { _id: string; count: number }[];
  byGrade: { _id: string; count: number }[];
  /** 8 种销售状态各自的数量 */
  byStatus: Record<CustomerStatus, number>;
}

export interface LetterStats {
  total: number;
  sent: number;
  draft: number;
  failed: number;
  sent7d: number;
  sent30d: number;
  channel: MailChannel;
  byDay: { _id: string; count: number }[];
}

/** 销售工作区里可点击跳转的客户摘要 */
export interface CustomerBrief {
  id: string;
  name: string;
  company?: string;
  country?: string;
  industry?: string;
  status: CustomerStatus;
  grade?: string;
  nextFollowUpAt?: string | Date | null;
  createdAt: string | Date;
}

/** Dashboard「最近跟进」条目（已带客户名） */
export interface RecentFollowUpItem {
  id: string;
  customerId: string;
  customerName: string;
  customerCompany?: string;
  method: FollowUpMethod;
  result: FollowUpResult;
  content: string;
  followUpAt: string | Date;
}

/** 仪表盘销售工作区：今日任务 / 逾期提醒 / 最近跟进与开发 */
export interface SalesWorkspace {
  followUpToday: number;
  followUpOverdue: number;
  followUpUpcoming: number;
  newCustomersToday: number;
  lettersSentToday: number;
  overdueCustomers: CustomerBrief[];
  todayFollowUpCustomers: CustomerBrief[];
  recentFollowUps: RecentFollowUpItem[];
  recentCustomers: CustomerBrief[];
}

export interface OverviewStats {
  customer: CustomerStats;
  letter: LetterStats;
  developmentRate: number;
  recentLetters: DevelopmentLetter[];
  /** 销售工作区（今日待跟进 / 逾期 / 最近跟进等） */
  workspace: SalesWorkspace;
  /** 决策分析（时间区间 / 国家分布 / 转化漏斗 / 报价与成交额 / 高优跟进榜） */
  analytics?: DecisionAnalytics;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  timestamp: string;
  env: string;
  database: string;
  mailChannel: MailChannel;
  version: string;
}

/** 老客户补齐三封开发信：单个客户的步骤计划 */
export interface OutreachSequencePlan {
  customerId: string;
  name: string;
  status: CustomerStatus;
  email?: string;
  sentCount: number;
  draftSteps: number[];
  missingSteps: number[];
  skipReason?: string;
  lastError?: string;
}

export interface OutreachSequencePreview {
  requested: number;
  eligible: number;
  skipped: number;
  totalDrafts: number;
  plans: OutreachSequencePlan[];
}

export interface OutreachSequenceResult extends OutreachSequencePreview {
  created: { customerId: string; step: number; taskId: string }[];
  failed: { customerId: string; step: number; message: string }[];
}

/** 老客户草稿整理：删除重复草稿并补齐第几封标记 */
export interface DraftCleanupItem {
  id: string;
  subject: string;
  step: number;
  reason?: string;
}

export interface DraftCleanupPlan {
  customerId: string;
  name: string;
  draftCount: number;
  keepCount: number;
  removeCount: number;
  relabelCount: number;
  sentStepUpdates: number;
  keep: DraftCleanupItem[];
  remove: DraftCleanupItem[];
  skipReason?: string;
}

export interface DraftCleanupPreview {
  requested: number;
  customers: number;
  totalDrafts: number;
  kept: number;
  removed: number;
  relabeled: number;
  sentStepUpdates: number;
  plans: DraftCleanupPlan[];
}

export interface DraftCleanupResult extends DraftCleanupPreview {
  deleted: number;
  updated: number;
  failed: { customerId: string; message: string }[];
}

/* ---------------------------- 自动开发 ---------------------------- */

export interface OutreachAutomationConfig {
  rolloutMode: 'shadow' | 'pilot' | 'active';
  id: string;
  enabled: boolean;
  pausedReason?: string;
  dailyLimit: number;
  perDomainLimit: number;
  windowStart: string;
  windowEnd: string;
  timezone: string;
  useBuyerTimezone?: boolean;
  autoPullFromProspects?: boolean;
  autoPullMinScore?: number;
  minPacingSeconds?: number;
  maxPacingSeconds?: number;
  version: number;
}

export interface OutreachAutomationMailbox {
  email: string;
  displayName: string;
  channel: 'mock' | 'smtp';
  canSend: boolean;
  reason?: string;
  usedToday: number;
  dailyLimit: number;
  warmup?: {
    enabled: boolean;
    effectiveLimit: number;
    activeSendDays: number;
    recentSentCount: number;
    recentHardBounceCount: number;
    cooledDownUntil?: string;
    reason?: string;
  };
}

export type OutreachDraftStage =
  | 'reverify_queued'
  | 'waiting_model'
  | 'draft_saved_verified'
  | 'draft_audit_failed'
  | 'send_gate_blocked'
  | 'waiting_delivery'
  | 'delivery_cancelled'
  | 'delivery_uncertain'
  | 'task_failed'
  | 'delivery_failed'
  | 'none';

export type OutreachSendGateCode =
  | 'missing_supplier_evidence'
  | 'offer_unauthorized'
  | 'offer_condition_unmet'
  | 'paragraph_too_long'
  | 'word_count'
  | 'cta_count'
  | 'body_changed'
  | 'stale_knowledge'
  | 'other_send_gate';

export interface OutreachSendGateDetail {
  code: OutreachSendGateCode;
  label: string;
  detail: string;
  guidance: string;
  wordCount?: number;
  paragraphCount?: number;
  maxParagraphWords?: number;
  canStripOffer?: boolean;
  canSplitParagraphs?: boolean;
  canRecheck?: boolean;
}

export interface OutreachDraftAuditDetail {
  completeness?: string;
  factAuditMode?: string;
  failureCategory?: string;
  failureCategoryLabel?: string;
  failureCode?: string;
  failureStage?: string;
  failureStageLabel?: string;
  failureDetail?: string;
  summary: string;
  checksTotal: number;
  checksFailed: number;
  failedChecks: { id: string; status: string; excerpt: string; reason: string }[];
  rebuiltAndFailedAgain?: boolean;
  previousError?: string;
}

export interface OutreachEnrollmentErrorHistoryItem {
  at: string;
  step?: number;
  message: string;
  resolvedAt?: string;
  resolvedReason?: string;
}

export interface OutreachAutomationQueueRow {
  id: string;
  customerId: string;
  customerName: string;
  company?: string;
  email?: string;
  customerStatus: string;
  status: 'active' | 'paused' | 'blocked' | 'completed' | 'failed';
  pauseOrigin?: 'manual' | 'system' | 'unknown';
  pauseSummary?: string;
  canCheckAndResume?: boolean;
  continuationPending?: boolean;
  currentStep: number;
  actualStep: number;
  nextStep: number;
  phase: 'waiting' | 'generating' | 'ready' | 'sending' | 'due' | 'paused' | 'blocked' | 'completed' | 'failed';
  draftStage?: OutreachDraftStage;
  deliveryStatus?: 'waiting_delivery' | 'cancelled' | 'uncertain' | 'failed' | 'sent';
  draftReady: boolean;
  draftId?: string;
  draftNeedsReverify?: boolean;
  draftAuditReason?: string;
  draftAuditDetail?: OutreachDraftAuditDetail;
  sendGateDetail?: OutreachSendGateDetail;
  flaggedExcerpts?: { text: string; reason: string; status?: string }[];
  contextWarnings?: { code: string; message: string }[];
  pausedReadyToResume?: boolean;
  deliveryUncertain?: boolean;
  deliveryError?: string;
  failedLetterId?: string;
  cancelledLetterId?: string;
  cancelledReason?: string;
  cancelOrigin?: string;
  isRuleStopped?: boolean;
  errorHistory?: OutreachEnrollmentErrorHistoryItem[];
  draftUpdatedAt?: string;
  taskId?: string;
  taskStatus?: string;
  taskStep?: string;
  taskStepLabel?: string;
  taskError?: string;
  taskErrorCode?: string;
  taskRetryAt?: string;
  taskDurationMs?: number;
  effectiveTimezone?: string;
  timezoneSource?: 'explicit' | 'country' | 'fallback';
  recipientWindowOpen?: boolean;
  nextRunAt: string;
  nextSendLocalLabel?: string;
  lastError?: string;
  lastSentAt?: string;
}

export interface OutreachAutomationRecentRow {
  letterId: string;
  customerId: string;
  customerName: string;
  step: number;
  sentAt: string;
  status: LetterStatus;
}

export interface ProjectApprovedProofBlock {
  id: string;
  slot: 'identity' | 'proof' | 'cta';
  label: string;
  text: string;
  sourceKnowledgeId?: string;
  enabled: boolean;
}

export interface OutreachAutomationOverview {
  config: OutreachAutomationConfig;
  windowOpen: boolean;
  circuit?: {
    open: boolean;
    openCount: number;
    cooldownRemainingMs: number;
  };
  mailbox: OutreachAutomationMailbox | null;
  stats: {
    eligible: number;
    enrolled: number;
    active: number;
    paused: number;
    completed: number;
    blocked: number;
    ruleStopped?: number;
    failed: number;
    circuitFailed?: number;
    aiFailed?: number;
    unverifiedDrafts?: number;
    rebuildableUnverifiedDrafts?: number;
    sendGateBlockedDrafts?: number;
    contextWarningDrafts?: number;
    pausedReadyCount?: number;
    checkAndResumeCount?: number;
    continuationPendingCount?: number;
    deliveryUncertainCount?: number;
    deliveryFailedCount?: number;
    deliveryCancelledCount?: number;
    actionNeededCount?: number;
    exceptionQueueCount?: number;
    approvedProofBlocksCount?: number;
    queuedTasks?: number;
    runningTasks?: number;
    retryingTasks?: number;
    activeFailedTasks?: number;
    historicalFailedTasks?: number;
    failedTasks?: number;
    sentToday: number;
    remainingToday: number;
  };
  queue: OutreachAutomationQueueRow[];
  recent: OutreachAutomationRecentRow[];
}

export interface OutreachAutomationStartResult {
  enrolled: number;
  skipped: number;
  overview: OutreachAutomationOverview;
}

export interface OutreachLiveTelemetry {
  config: {
    enabled: boolean;
    autoPullFromProspects: boolean;
    autoPullMinScore: number;
    dailyLimit: number;
    rolloutMode: 'shadow' | 'pilot' | 'active';
    windowStart: string;
    windowEnd: string;
    timezone: string;
    useBuyerTimezone: boolean;
    lastTickAt: string | null;
    nextPacingAt: string | null;
  };
  prospectPool: {
    availableCount: number;
    pulledTodayCount: number;
    recentPulled: Array<{
      id: string;
      name: string;
      country: string;
      industry: string;
      score: number;
      status: string;
    }>;
  };
  pipeline: {
    poolReady: number;
    drafting: number;
    readyToSend: number;
    sentToday: number;
    dailyLimit: number;
    activeCount: number;
    pausedCount: number;
    blockedCount: number;
    completedCount: number;
    sent7d: number;
    opened7d: number;
    replied7d: number;
  };
  currentActivity: {
    activeCustomerName: string;
    activeCompany: string;
    activeStep: number;
    windowOpen: boolean;
    nextPacingAt: string | null;
    summary: string;
  };
  recentOutcomes: Array<{
    id: string;
    kind: 'replied' | 'opened' | 'sent';
    customerName: string;
    company: string;
    detail: string;
    at: string;
  }>;
  signals: Array<{
    id: string;
    agent: 'SCOUT' | 'DRAFTER' | 'SCHEDULER' | 'SENTINEL' | 'GUARD';
    color: 'cyan' | 'purple' | 'amber' | 'emerald' | 'rose';
    message: string;
    at: string;
  }>;
  geoTargets?: Array<{
    country: string;
    timezone: string;
    totalCount: number;
    activeCount: number;
    pausedCount: number;
    sentCount: number;
    repliedCount: number;
    sampleCompany: string;
  }>;
}
