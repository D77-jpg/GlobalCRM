/**
 * 前端常量
 * ------------------------------------------------------------------
 * 枚举值与后端 server/src/constants/index.ts 保持一致。
 * 运行时优先使用 GET /api/meta 下发的定义（见 store/meta.store.ts），
 * 这里的常量作为「接口未返回前的兜底」与 UI 文案来源。
 */
import type {
  CustomerPriority,
  CustomerStatus,
  FollowUpFilter,
  FollowUpMethod,
  FollowUpResult,
  ImportField,
  LetterStatus,
  QuotationCurrency,
  QuotationStatus,
  TemplateCategory,
  TimelineEventType,
  UserRole,
  UserStatus,
} from '@/types';

/* ---------------------------- 存储键 ---------------------------- */

export const STORAGE_KEYS = {
  /** 旧版本地 token；仅用于升级时清理，不再写入 */
  token: 'cdlm-token',
  theme: 'cdlm-theme',
  sidebar: 'cdlm-sidebar-collapsed',
  pageSize: 'cdlm-page-size',
  /** 记住上次使用的开发信模板，提升连续发信效率 */
  lastTemplate: 'cdlm-last-letter-template',
  activeProject: 'cdlm-active-project',
  /** 客户详情页「客户信息」是否展开全部字段（业务员常看的字段默认收起其余部分） */
  customerInfoExpanded: 'cdlm-customer-info-expanded',
  /** UI language: zh (default) or en. */
  language: 'cdlm-language',
} as const;

/** 仅保存尚未同步到服务端的随手记；后缀为 userId:projectId。 */
export const SCRATCHPAD_PENDING_PREFIX = 'cdlm-scratchpad-pending:';

/** 与后端模型限制保持一致。 */
export const SCRATCHPAD_MAX_LENGTH = 50_000;

/* ---------------------------- 路由 ---------------------------- */

export const ROUTES = {
  login: '/login',
  resetPassword: '/reset-password',
  pricing: '/pricing',
  help: '/help',
  legal: '/legal',
  dashboard: '/',
  customers: '/customers',
  customs: '/customs',
  customerDetail: '/customers/:id',
  prospecting: '/prospecting',
  outreachAutomation: '/outreach-automation',
  socialWorkbench: '/social-workbench',
  channels: '/channels',
  letters: '/letters',
  templates: '/templates',
  quotations: '/quotations',
  products: '/products',
  users: '/users',
  projects: '/projects',
  onboarding: '/onboarding',
  mailCompliance: '/mail-compliance',
  agentDiagnostics: '/agent-diagnostics',
  aiSettings: '/ai-settings',
  organization: '/organization',
  billing: '/billing',
  platform: '/platform',
  oauthApplications: '/security/applications',
  oauthClients: '/platform/oauth-clients',
} as const;

/** 生成客户详情页路径 */
export const customerDetailPath = (id: string): string => `/customers/${id}`;

/* ---------------------------- 状态文案与样式 ---------------------------- */

/** 8 种销售状态的取值顺序（也用于下拉 / 漏斗的展示顺序） */
export const CUSTOMER_STATUS_VALUES = [
  'pending',
  'contacted',
  'replied',
  'interested',
  'quoting',
  'negotiating',
  'won',
  'lost',
] as const;

export const CUSTOMER_STATUS_LABEL: Record<CustomerStatus, string> = {
  pending: '待开发',
  contacted: '已联系',
  replied: '已回复',
  interested: '有意向',
  quoting: '报价中',
  negotiating: '谈判中',
  won: '已成交',
  lost: '已流失',
};

export const CUSTOMER_STATUS_OPTIONS: { value: CustomerStatus; label: string }[] =
  CUSTOMER_STATUS_VALUES.map((value) => ({ value, label: CUSTOMER_STATUS_LABEL[value] }));

/**
 * Status badges: a restrained semantic spectrum. Neutral = not started,
 * blue = outreach, green = reply/won, amber/orange = commercial interest,
 * violet = negotiation, rose = lost. Tags, grades and source stay neutral.
 */
export const CUSTOMER_STATUS_BADGE_CLASS: Record<CustomerStatus, string> = {
  pending: 'border-slate-200/90 bg-slate-50 text-slate-600 dark:border-slate-400/20 dark:bg-slate-400/10 dark:text-slate-300',
  contacted: 'border-sky-200/80 bg-sky-50/70 text-sky-700 dark:border-sky-400/20 dark:bg-sky-400/10 dark:text-sky-300',
  replied: 'border-emerald-200/80 bg-emerald-50/70 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300',
  interested: 'border-amber-200/80 bg-amber-50/70 text-amber-700 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-300',
  quoting: 'border-orange-200/80 bg-orange-50/70 text-orange-700 dark:border-orange-400/20 dark:bg-orange-400/10 dark:text-orange-300',
  negotiating: 'border-violet-200/80 bg-violet-50/70 text-violet-700 dark:border-violet-400/20 dark:bg-violet-400/10 dark:text-violet-300',
  won: 'border-emerald-300/80 bg-emerald-100/70 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-400/15 dark:text-emerald-200',
  lost: 'border-rose-200/80 bg-rose-50/70 text-rose-700 dark:border-rose-400/20 dark:bg-rose-400/10 dark:text-rose-300',
};

/**
 * 销售漏斗 / 状态分布条形的实心填充色，与上方徽章调色板一一对应。
 * 仅用于 Dashboard 漏斗的条形背景。
 */
export const CUSTOMER_STATUS_BAR_CLASS: Record<CustomerStatus, string> = {
  pending: 'bg-slate-400',
  contacted: 'bg-sky-500',
  replied: 'bg-teal-500',
  interested: 'bg-amber-500',
  quoting: 'bg-orange-500',
  negotiating: 'bg-violet-500',
  won: 'bg-emerald-500',
  lost: 'bg-rose-500',
};

/** 跟进时间筛选项 */
export const FOLLOW_UP_FILTER_OPTIONS: { value: FollowUpFilter; label: string }[] = [
  { value: 'all', label: '全部跟进' },
  { value: 'today', label: '今天待跟进' },
  { value: 'overdue', label: '已逾期' },
  { value: 'upcoming', label: '未来' },
];

/* ---------------------------- 跟进记录（方式 / 结果） ---------------------------- */

/** 跟进方式取值顺序（与后端 FOLLOW_UP_METHOD 一致） */
export const FOLLOW_UP_METHOD_VALUES = ['email', 'whatsapp', 'phone', 'chat', 'other'] as const;

export const FOLLOW_UP_METHOD_LABEL: Record<FollowUpMethod, string> = {
  email: '邮件',
  whatsapp: 'WhatsApp',
  phone: '电话',
  chat: '在线聊天',
  other: '其他',
};

export const FOLLOW_UP_METHOD_OPTIONS: { value: FollowUpMethod; label: string }[] =
  FOLLOW_UP_METHOD_VALUES.map((value) => ({ value, label: FOLLOW_UP_METHOD_LABEL[value] }));

/** 跟进结果取值顺序（与后端 FOLLOW_UP_RESULT 一致） */
export const FOLLOW_UP_RESULT_VALUES = [
  'no_reply',
  'replied',
  'interested',
  'quoted',
  'negotiating',
  'won',
  'no_need',
  'other',
] as const;

export const FOLLOW_UP_RESULT_LABEL: Record<FollowUpResult, string> = {
  no_reply: '无回复',
  replied: '已回复',
  interested: '有兴趣',
  quoted: '报价',
  negotiating: '谈判',
  won: '成交',
  no_need: '暂无需求',
  other: '其他',
};

export const FOLLOW_UP_RESULT_OPTIONS: { value: FollowUpResult; label: string }[] =
  FOLLOW_UP_RESULT_VALUES.map((value) => ({ value, label: FOLLOW_UP_RESULT_LABEL[value] }));

/** 客户时间线事件文案 */
export const TIMELINE_EVENT_LABEL: Record<TimelineEventType, string> = {
  mail_received: '收到邮件',
  channel_message: '渠道消息',
  mail_opened: '首次打开邮件',
  mail_clicked: '首次点击邮件链接',
  created: '客户创建',
  letter: '开发信',
  followup: '跟进记录',
  quotation: '报价单',
  status_changed: '状态变化',
  followup_scheduled: '跟进计划',
  owner_changed: '负责人转交',
};

/* ---------------------------- 开发信模板分类 ---------------------------- */

/** 模板分类取值顺序（与后端 TEMPLATE_CATEGORY 一致） */
export const TEMPLATE_CATEGORY_VALUES = [
  'first_contact',
  'product',
  'quote',
  'followup',
  'festival',
  'other',
] as const;

export const TEMPLATE_CATEGORY_LABEL: Record<TemplateCategory, string> = {
  first_contact: '首次开发',
  product: '产品推荐',
  quote: '报价',
  followup: '跟进',
  festival: '节日',
  other: '其他',
};

export const TEMPLATE_CATEGORY_OPTIONS: { value: TemplateCategory; label: string }[] =
  TEMPLATE_CATEGORY_VALUES.map((value) => ({ value, label: TEMPLATE_CATEGORY_LABEL[value] }));

/** 模板筛选下拉：全部 + 各分类 */
export const TEMPLATE_CATEGORY_FILTER_OPTIONS: { value: TemplateCategory | 'all'; label: string }[] = [
  { value: 'all', label: '全部分类' },
  ...TEMPLATE_CATEGORY_OPTIONS,
];

export const LETTER_STATUS_LABEL: Record<LetterStatus, string> = {
  queued: '等待发送', scheduled: '定时发送', sending: '发送中', retrying: '等待重试', cancelled: '已取消，未发送',
  draft: '草稿',
  sent: '已发送',
  opened: '已打开',
  failed: '发送失败',
};

export const LETTER_STATUS_BADGE_CLASS: Record<LetterStatus, string> = {
  queued: 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300',
  scheduled: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-400/10 dark:text-violet-300',
  sending: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/20 dark:bg-sky-400/10 dark:text-sky-300',
  retrying: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-300',
  cancelled: 'border-border bg-muted/40 text-muted-foreground',
  draft: 'border-amber-200/80 bg-amber-50/80 text-amber-700 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-300',
  sent: 'border-emerald-200/80 bg-emerald-50/70 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300',
  opened: 'border-sky-200/80 bg-sky-50/70 text-sky-700 dark:border-sky-400/20 dark:bg-sky-400/10 dark:text-sky-300',
  failed: 'border-rose-200/80 bg-rose-50/70 text-rose-700 dark:border-rose-400/20 dark:bg-rose-400/10 dark:text-rose-300',
};

export const LETTER_STATUS_OPTIONS: { value: LetterStatus | 'all'; label: string }[] = [
  { value: 'all', label: '全部状态' },
  { value: 'sent', label: '已发送' },
  { value: 'opened', label: '已打开' },
  { value: 'draft', label: '草稿' },
  { value: 'scheduled', label: '定时发送' },
  { value: 'queued', label: '等待发送' },
  { value: 'cancelled', label: '已取消，未发送' },
  { value: 'failed', label: '发送失败' },
];

export const MAIL_CHANNEL_LABEL: Record<string, string> = {
  mock: '模拟发送',
  smtp: '邮箱直发',
};

export const CUSTOMER_SOURCE_LABEL: Record<string, string> = {
  manual: '手工录入',
  excel: 'Excel 导入',
  seed: '初始化数据',
  integration: '集成同步',
  prospecting: '主动开发',
  mail: '邮件来访',
};

/* ---------------------------- 报价单（V2 报价管理） ---------------------------- */

/** 报价单状态取值顺序（与后端 QUOTATION_STATUS 一致） */
export const QUOTATION_STATUS_VALUES = [
  'draft',
  'sent',
  'negotiating',
  'accepted',
  'rejected',
  'expired',
] as const;

export const QUOTATION_STATUS_LABEL: Record<QuotationStatus, string> = {
  draft: '草稿',
  sent: '已发送',
  negotiating: '谈判中',
  accepted: '已接受',
  rejected: '已拒绝',
  expired: '已过期',
};

export const QUOTATION_STATUS_OPTIONS: { value: QuotationStatus; label: string }[] =
  QUOTATION_STATUS_VALUES.map((value) => ({ value, label: QUOTATION_STATUS_LABEL[value] }));

/** 状态筛选下拉：全部 + 各状态 */
export const QUOTATION_STATUS_FILTER_OPTIONS: { value: QuotationStatus | 'all'; label: string }[] = [
  { value: 'all', label: '全部状态' },
  ...QUOTATION_STATUS_OPTIONS,
];

/**
 * 报价单状态彽章配色：草稿=石板灰 / 已发送=蓝 / 谈判中=紫 /
 * 已接受=翠绿 / 已拒绝=玫红 / 已过期=琥珀。
 */
export const QUOTATION_STATUS_BADGE_CLASS: Record<QuotationStatus, string> = {
  draft: 'border-slate-200/90 bg-slate-50 text-slate-600 dark:border-slate-500/25 dark:bg-slate-500/10 dark:text-slate-300',
  sent: 'border-sky-200/90 bg-sky-50/80 text-sky-700 dark:border-sky-400/25 dark:bg-sky-400/10 dark:text-sky-300',
  negotiating: 'border-violet-200/90 bg-violet-50/80 text-violet-700 dark:border-violet-400/25 dark:bg-violet-400/10 dark:text-violet-300',
  accepted: 'border-emerald-200/90 bg-emerald-50/80 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300',
  rejected: 'border-rose-200/90 bg-rose-50/80 text-rose-700 dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-300',
  expired: 'border-amber-200/90 bg-amber-50/80 text-amber-700 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-300',
};

/** 报价币种取值顺序（与后端 QUOTATION_CURRENCY 一致），默认 USD */
export const QUOTATION_CURRENCY_VALUES = [
  'USD',
  'EUR',
  'GBP',
  'CNY',
  'JPY',
  'HKD',
  'AUD',
  'CAD',
  'CHF',
  'SGD',
  'AED',
  'NZD',
] as const;

export const QUOTATION_CURRENCY_OPTIONS: { value: QuotationCurrency; label: string }[] =
  QUOTATION_CURRENCY_VALUES.map((value) => ({ value, label: value }));

/* ---------------------------- 业务来源（leadSource） ---------------------------- */

/**
 * 规范化业务来源默认清单（与后端 CUSTOMER_LEAD_SOURCE 一致）。
 * 表单里作为 Select 选项；但导入 / 编辑允许保留任意自定义值（如「Dubai Exhibition」）。
 */
export const CUSTOMER_LEAD_SOURCE_VALUES = [
  'Excel Import',
  'Website',
  'Alibaba',
  'Made-in-China',
  'Google',
  'Facebook',
  'LinkedIn',
  'WhatsApp',
  'Exhibition',
  'Referral',
  'Existing Customer',
  'Other',
] as const;

export const CUSTOMER_LEAD_SOURCE_OPTIONS: { value: string; label: string }[] =
  CUSTOMER_LEAD_SOURCE_VALUES.map((value) => ({ value, label: value }));

/** 列表「来源」筛选下拉：不限 + 各规范来源 */
export const CUSTOMER_LEAD_SOURCE_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: 'all', label: '全部来源' },
  { value: 'globalsite', label: 'GlobalSite' },
  ...CUSTOMER_LEAD_SOURCE_OPTIONS,
];

/* ---------------------------- 跟进优先级（priority） ---------------------------- */

/** 优先级取值顺序（与后端 CUSTOMER_PRIORITY 一致） */
export const CUSTOMER_PRIORITY_VALUES = ['high', 'medium', 'low'] as const;

export const CUSTOMER_PRIORITY_LABEL: Record<CustomerPriority, string> = {
  high: '高',
  medium: '中',
  low: '低',
};

export const CUSTOMER_PRIORITY_OPTIONS: { value: CustomerPriority; label: string }[] =
  CUSTOMER_PRIORITY_VALUES.map((value) => ({ value, label: CUSTOMER_PRIORITY_LABEL[value] }));

/** 列表筛选下拉：不限 + 各优先级 */
export const CUSTOMER_PRIORITY_FILTER_OPTIONS: { value: CustomerPriority | 'all'; label: string }[] = [
  { value: 'all', label: '全部优先级' },
  ...CUSTOMER_PRIORITY_OPTIONS,
];

/** 优先级徽章配色：高=玫红 / 中=琥珀 / 低=石板灰 */
export const CUSTOMER_PRIORITY_BADGE_CLASS: Record<CustomerPriority, string> = {
  high: 'border-transparent bg-rose-50 text-rose-600 dark:bg-rose-400/15 dark:text-rose-300',
  medium: 'border-transparent bg-amber-50 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300',
  low: 'border-transparent bg-slate-100 text-slate-500 dark:bg-slate-400/15 dark:text-slate-300',
};

/** Excel 中「优先级」列的取值 → 系统枚举（与后端 priorityImportSchema 容错映射一致） */
export const PRIORITY_TEXT_MAP: Record<string, CustomerPriority> = {
  high: 'high',
  h: 'high',
  urgent: 'high',
  高: 'high',
  紧急: 'high',
  medium: 'medium',
  mid: 'medium',
  m: 'medium',
  normal: 'medium',
  中: 'medium',
  普通: 'medium',
  low: 'low',
  l: 'low',
  低: 'low',
};

/* ---------------------------- 用户角色 ---------------------------- */

/** 角色取值顺序（与后端 UserRole 一致） */
export const USER_ROLE_VALUES = ['admin', 'project_admin', 'user', 'viewer'] as const;

export const USER_ROLE_LABEL: Record<UserRole, string> = {
  admin: '系统管理员',
  project_admin: '项目管理员',
  user: '销售',
  viewer: '只读',
};

export const USER_ROLE_OPTIONS: { value: UserRole; label: string }[] =
  USER_ROLE_VALUES.map((value) => ({ value, label: USER_ROLE_LABEL[value] }));

/** 角色徽章：管理员用深色文字强调，业务员保持中性。 */
export const USER_ROLE_BADGE_CLASS: Record<UserRole, string> = {
  admin: 'border-border bg-muted text-foreground',
  project_admin: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/20 dark:bg-sky-400/10 dark:text-sky-300',
  user: 'border-border bg-card text-muted-foreground',
  viewer: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-300',
};

/* ---------------------------- 用户账号状态 ---------------------------- */

/** 账号状态取值顺序（与后端 UserStatus 一致） */
export const USER_STATUS_VALUES = ['active', 'disabled'] as const;

export const USER_STATUS_LABEL: Record<UserStatus, string> = {
  active: '启用',
  disabled: '已停用',
};

/** 账号状态徽章配色：启用=翠绿 / 停用=石板灰 */
export const USER_STATUS_BADGE_CLASS: Record<UserStatus, string> = {
  active: 'border-emerald-200/70 bg-emerald-50/60 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300',
  disabled: 'border-border bg-muted text-muted-foreground',
};

/* ---------------------------- 开发信占位符 ---------------------------- */

export interface PlaceholderDef {
  key: string;
  label: string;
  token: string;
  /** 编辑器上方按钮的分组 */
  group: '客户信息' | '我方信息';
}

/**
 * 占位符兜底定义（/api/meta 加载完成后会被后端下发的清单覆盖）。
 * 新增或改名时必须同步修改后端 constants/index.ts 的 LETTER_PLACEHOLDERS，
 * 否则离线兜底与真实可用的占位符会对不上。
 */
export const PLACEHOLDER_DEFS: PlaceholderDef[] = [
  { key: 'name', label: '客户姓名', token: '{{name}}', group: '客户信息' },
  { key: 'firstName', label: '名字', token: '{{firstName}}', group: '客户信息' },
  { key: 'company', label: '公司名称', token: '{{company}}', group: '客户信息' },
  { key: 'email', label: '邮箱', token: '{{email}}', group: '客户信息' },
  { key: 'phone', label: '手机号', token: '{{phone}}', group: '客户信息' },
  { key: 'title', label: '职位', token: '{{title}}', group: '客户信息' },
  { key: 'industry', label: '行业', token: '{{industry}}', group: '客户信息' },
  { key: 'country', label: '国家 / 地区', token: '{{country}}', group: '客户信息' },
  { key: 'address', label: '地址', token: '{{address}}', group: '客户信息' },
  { key: 'customerWebsite', label: '客户官网', token: '{{customerWebsite}}', group: '客户信息' },
  { key: 'grade', label: '客户等级', token: '{{grade}}', group: '客户信息' },
  { key: 'notes', label: '备注', token: '{{notes}}', group: '客户信息' },
  { key: 'companyName', label: '我方公司名', token: '{{companyName}}', group: '我方信息' },
  { key: 'companyWebsite', label: '我方官网', token: '{{companyWebsite}}', group: '我方信息' },
  { key: 'moq', label: '最低起订量', token: '{{moq}}', group: '我方信息' },
  { key: 'senderName', label: '发件人署名', token: '{{senderName}}', group: '我方信息' },
];

/* ---------------------------- Excel 导入字段定义 ---------------------------- */

export interface ImportFieldDef {
  /** 目标字段名（提交给后端） */
  field: ImportField;
  /** 中文列名 */
  label: string;
  /** 英文列名（模板双语表头） */
  labelEn: string;
  required: boolean;
  /**
   * 自动识别用的表头别名。
   * 匹配前会做：去空格、转小写、去掉括号内容与常见标点。
   */
  aliases: string[];
  hint?: string;
}

export const IMPORT_FIELDS: ImportFieldDef[] = [
  {
    field: 'name',
    label: '姓名',
    labelEn: 'Name',
    required: true,
    aliases: ['name', 'fullname', 'contact', 'contactname', 'contactperson', '姓名', '客户姓名', '联系人', '名字'],
  },
  {
    field: 'company',
    label: '公司',
    labelEn: 'Company',
    required: false,
    aliases: ['company', 'companyname', 'organization', 'org', 'business', '公司', '公司名称', '企业', '企业名称'],
  },
  {
    field: 'email',
    label: '邮箱',
    labelEn: 'Email',
    required: false,
    aliases: ['email', 'emailaddress', 'mail', 'e-mail', '邮箱', '电子邮件', '电邮', '邮件地址', 'email地址'],
    hint: '发送开发信的必要条件；为空时需要手动指定收件人',
  },
  {
    field: 'phone',
    label: '手机号',
    labelEn: 'Phone',
    required: false,
    aliases: ['phone', 'phonenumber', 'mobile', 'tel', 'telephone', 'cell', '手机', '手机号', '电话', '联系电话'],
  },
  {
    field: 'title',
    label: '职位',
    labelEn: 'Title',
    required: false,
    aliases: ['title', 'position', 'jobtitle', 'role', '职位', '职务', '头衔'],
  },
  {
    field: 'industry',
    label: '行业',
    labelEn: 'Industry',
    required: false,
    aliases: ['industry', 'sector', 'category', '行业', '所属行业', '品类'],
  },
  {
    field: 'address',
    label: '地址',
    labelEn: 'Address',
    required: false,
    aliases: ['address', 'location', 'street', '地址', '联系地址', '通讯地址'],
  },
  {
    field: 'country',
    label: '国家',
    labelEn: 'Country',
    required: false,
    aliases: ['country', 'region', 'nation', 'market', '国家', '地区', '国家地区', '市场'],
  },
  {
    field: 'website',
    label: '官网',
    labelEn: 'Website',
    required: false,
    aliases: ['website', 'site', 'url', 'web', 'domain', 'homepage', '官网', '网站', '网址'],
  },
  {
    field: 'grade',
    label: '等级',
    labelEn: 'Grade',
    required: false,
    aliases: ['grade', 'level', 'tier', 'class', '等级', '客户等级', '级别'],
  },
  {
    field: 'notes',
    label: '备注',
    labelEn: 'Notes',
    required: false,
    aliases: ['notes', 'note', 'remark', 'remarks', 'comment', 'comments', 'description', '备注', '说明', '描述'],
  },
  {
    field: 'status',
    label: '状态',
    labelEn: 'Status',
    required: false,
    aliases: ['status', 'state', 'stage', 'devstatus', '状态', '开发状态', '客户状态', '阶段'],
    hint: '接受 8 种状态（待开发 / 已联系 / 已回复 / 有意向 / 报价中 / 谈判中 / 已成交 / 已流失）及对应英文；旧值「已开发 / developed」自动归为「已联系」；留空按导入设置中的默认状态处理',
  },
  {
    field: 'tags',
    label: '标签',
    labelEn: 'Tags',
    required: false,
    aliases: ['tags', 'tag', 'labels', '标签', '标记'],
    hint: '多个标签用英文逗号或中文顿号分隔',
  },
  {
    field: 'leadSource',
    label: '来源',
    labelEn: 'Source',
    required: false,
    aliases: ['leadsource', 'source', 'originsource', 'customersource', 'from', 'channel', '来源', '客户来源', '渠道', '获客渠道'],
    hint: '可选择规范来源（Website / Alibaba / Exhibition 等），也可保留自定义值（如 Dubai Exhibition）',
  },
  {
    field: 'priority',
    label: '优先级',
    labelEn: 'Priority',
    required: false,
    aliases: ['priority', 'followuppriority', 'urgency', '优先级', '跟进优先级', '紧急程度'],
    hint: '接受 高 / 中 / 低 及 High / Medium / Low；留空默认「中」',
  },
  {
    field: 'whatsapp',
    label: 'WhatsApp',
    labelEn: 'WhatsApp',
    required: false,
    aliases: ['whatsapp', 'whatsap', 'wa', 'whatsappnumber', 'whatsapp号码'],
  },
  {
    field: 'skype',
    label: 'Skype',
    labelEn: 'Skype',
    required: false,
    aliases: ['skype', 'skypeid', 'skypename', 'skype账号'],
  },
  {
    field: 'linkedin',
    label: 'LinkedIn',
    labelEn: 'LinkedIn',
    required: false,
    aliases: ['linkedin', 'linkedinurl', 'linkedinprofile', 'linkin', '领英'],
  },
  {
    field: 'facebook',
    label: 'Facebook',
    labelEn: 'Facebook',
    required: false,
    aliases: ['facebook', 'fb', 'facebookurl', 'facebookpage', '脸书'],
  },
  {
    field: 'instagram',
    label: 'Instagram',
    labelEn: 'Instagram',
    required: false,
    aliases: ['instagram', 'insta', 'ig', 'instagramurl', '照片墙'],
  },
  {
    field: 'interestedProducts',
    label: '感兴趣产品',
    labelEn: 'Interested Products',
    required: false,
    aliases: ['interestedproducts', 'products', 'product', 'productofinterest', 'interest', '感兴趣产品', '意向产品', '产品'],
    hint: '客户感兴趣的产品，多个可用逗号分隔',
  },
  {
    field: 'productModel',
    label: '产品型号',
    labelEn: 'Product Model',
    required: false,
    aliases: ['productmodel', 'model', 'modelno', 'itemno', '产品型号', '型号'],
  },
  {
    field: 'productCategory',
    label: '产品分类',
    labelEn: 'Product Category',
    required: false,
    aliases: ['productcategory', 'producttype', 'productclass', '产品分类', '产品类别'],
  },
  {
    field: 'expectedQuantity',
    label: '预计采购数量',
    labelEn: 'Expected Quantity',
    required: false,
    aliases: ['expectedquantity', 'quantity', 'qty', 'expectedqty', 'volume', '预计采购数量', '采购数量', '数量'],
  },
  {
    field: 'targetPrice',
    label: '目标价格',
    labelEn: 'Target Price',
    required: false,
    aliases: ['targetprice', 'price', 'target', 'expectedprice', '目标价格', '目标价', '价格'],
  },
  {
    field: 'moq',
    label: 'MOQ',
    labelEn: 'MOQ',
    required: false,
    aliases: ['moq', 'minorder', 'minimumorder', 'minorderquantity', '最小起订量', '起订量'],
    hint: '客户可接受 / 关注的最低起订量',
  },
  {
    field: 'requirementNotes',
    label: '需求备注',
    labelEn: 'Requirement Notes',
    required: false,
    aliases: ['requirementnotes', 'requirements', 'requirement', 'demand', '需求备注', '需求说明', '需求'],
  },
];

/** Excel 中「状态」列的取值 → 系统枚举（与后端 STATUS_ALIASES 保持一致） */
export const STATUS_TEXT_MAP: Record<string, CustomerStatus> = {
  pending: 'pending',
  undeveloped: 'pending',
  todo: 'pending',
  new: 'pending',
  lead: 'pending',
  '0': 'pending',
  待开发: 'pending',
  未开发: 'pending',
  新客户: 'pending',
  潜在: 'pending',
  潜在客户: 'pending',
  contacted: 'contacted',
  developed: 'contacted',
  done: 'contacted',
  sent: 'contacted',
  '1': 'contacted',
  已联系: 'contacted',
  已开发: 'contacted',
  已发送: 'contacted',
  已跟进: 'contacted',
  replied: 'replied',
  reply: 'replied',
  response: 'replied',
  已回复: 'replied',
  回复: 'replied',
  interested: 'interested',
  intent: 'interested',
  有意向: 'interested',
  意向: 'interested',
  quoting: 'quoting',
  quote: 'quoting',
  quoted: 'quoting',
  报价中: 'quoting',
  报价: 'quoting',
  negotiating: 'negotiating',
  negotiation: 'negotiating',
  谈判中: 'negotiating',
  谈判: 'negotiating',
  won: 'won',
  closed: 'won',
  deal: 'won',
  已成交: 'won',
  成交: 'won',
  赢单: 'won',
  lost: 'lost',
  churned: 'lost',
  已流失: 'lost',
  流失: 'lost',
  输单: 'lost',
};

/** 通用默认开发信模板（私有品牌文案由项目品牌包 brandProfile.defaultLetterTemplate 注入） */
export const DEFAULT_LETTER_TEMPLATE = `<p>Hi {{firstName}},</p>
<p>I came across {{company}} and noticed your focus on {{industry}}.</p>
<p>At {{companyName}}, we support buyers with tailored products and dependable supply for your range.</p>
<p>Would it be useful if I shared a brief overview that fits your current lineup?</p>`;

/**
 * 开发信固定结尾（优先读取项目品牌包 brandProfile.signatureTitle / signatureLines / logoPath，
 * 公共前端源码不再硬编码私有品牌联系方式与话术）。
 */
export interface LetterSignatureProfile {
  marker: string;
  title: string;
  lines: readonly string[];
  logoPath?: string | null;
  logoAlt?: string;
}

interface ProjectSignatureSource {
  brandProfile?: {
    brandKey?: 'genesis' | 'ironhue' | 'velaturo' | 'general';
    signatureTitle?: string;
    signatureLines?: string[];
    logoPath?: string | null;
    defaultLetterSubject?: string;
    defaultLetterTemplate?: string;
  };
  code?: string;
  slug?: string;
  name?: string;
  companyName?: string;
  industry?: string;
  website?: string;
  mailFrom?: string;
}

const GENERIC_LETTER_SIGNATURE: LetterSignatureProfile = {
  marker: 'Sales Manager',
  title: 'Sales Manager',
  lines: ['GlobalCRM Workspace'],
  logoPath: null,
  logoAlt: 'Company Logo',
};

/** 通用默认签名导出（私有品牌签名通过项目品牌包下发至 project.brandProfile） */
export const LETTER_SIGNATURE = GENERIC_LETTER_SIGNATURE;

/** 仅根据当前项目资料与已导入的品牌包组装签名，公共源码不包含任何私有品牌联系方式。 */
export function letterSignatureForProject(project?: ProjectSignatureSource | null): LetterSignatureProfile {
  const companyName = String(project?.companyName || project?.name || 'Our team').trim();
  const industry = String(project?.industry || '').trim();
  const fallbackLines = [
    `${companyName}${industry ? ` · ${industry}` : ''}`,
    ...(project?.website ? [`Website ${project.website}`] : []),
    ...(project?.mailFrom ? [`Email ${project.mailFrom}`] : []),
  ];
  const title = project?.brandProfile?.signatureTitle?.trim() || `Sales Manager, ${companyName}`;
  const linesOverride = project?.brandProfile?.signatureLines?.map((line) => line.trim()).filter(Boolean);
  const logoPath = project?.brandProfile?.logoPath !== undefined ? project.brandProfile.logoPath : null;
  return {
    marker: title,
    title,
    lines: linesOverride?.length ? linesOverride : (fallbackLines.length ? fallbackLines : [companyName]),
    logoPath,
    logoAlt: companyName,
  };
}

function escapeSignatureText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 结尾 HTML（编辑器版本）：只写文字，不带图片。
 * 富文本编辑器（Quill）会把 `<img>`/`<hr>` 这类块级内容在回写时丢掉，
 * 所以编辑器里只放文字结尾；服务端落库/发送前会补上 logo 与分隔线（文字不变）。
 */
export function letterSignatureHtml(name: string, signature: LetterSignatureProfile = LETTER_SIGNATURE): string {
  const who = escapeSignatureText((name || '').trim() || 'Sales Team');
  const lines = signature.lines.map(escapeSignatureText).join('<br>');
  return `<p><strong>${who}</strong><br>${escapeSignatureText(signature.title)}<br>${lines}</p>`;
}

/** 结尾里的落款词 / 联系方式 / 姓名行（与 server 端 stripTrailingSignoff 的口径一致） */
function isSignoffLine(text: string): boolean {
  return /^(?:(?:best|kind|warm|many)(?:\s+(?:regards|wishes|thanks))?|regards|sincerely|thanks)[,.!\s]*$/i.test(text);
}
function isContactLine(text: string): boolean {
  if (text.length > 120) return false;
  return /^(?:\{\{\s*(?:senderName|companyName|companyWebsite|senderEmail)\s*\}\}|genesis|ironhue|www\.|https?:\/\/|[^@\s]+@[^@\s]+\.[a-z]{2,})/i.test(text);
}
function isNameLine(text: string): boolean {
  return text.length <= 60 && text.split(/\s+/).length <= 4 && !/\d/.test(text) && !isContactLine(text);
}

/**
 * 去掉正文尾部的老式落款（`Best regards,` / 姓名 / 公司 / 网址）。
 * 老草稿里常见这一串，直接追加固定结尾会出现两套签名，所以先剥掉再补。
 */
export function stripLegacySignoff(html: string): string {
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(`<div id="signature-root">${html}</div>`, 'text/html');
  const root = doc.getElementById('signature-root');
  if (!root) return html;
  let sawStrong = false;
  for (let guard = 0; guard < 12; guard++) {
    const last = root.lastElementChild as HTMLElement | null;
    if (!last) break;
    // 一个段落里可能用 <br> 连写多行（老模板就是这样），按行判断
    const lines = last.innerHTML
      .split(/<br\s*\/?>/i)
      .map((line) => {
        const holder = doc.createElement('span');
        holder.innerHTML = line;
        return (holder.textContent ?? '').trim();
      })
      .filter(Boolean);
    if (!lines.length) break;
    const strong = (isSignoffLine(lines[0]) && lines.slice(1).every((line) => isContactLine(line) || isNameLine(line)))
      || lines.every((line) => isContactLine(line));
    const nameOnly = lines.length === 1 && isNameLine(lines[0]) && sawStrong;
    if (!strong && !nameOnly) break;
    last.remove();
    sawStrong = sawStrong || strong;
  }
  return root.innerHTML;
}

const normalizeSignatureSpaces = (value: string) => value
  .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
  .replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000]/g, ' ')
  .replace(/[ \t]+/g, ' ');

const hasSignatureMarker = (html: string, signature: LetterSignatureProfile) => {
  const marker = normalizeSignatureSpaces(signature.marker).trim();
  if (!marker) return false;
  return normalizeSignatureSpaces(html).includes(marker);
};

/** 已有固定结尾时只替换结尾，保留业务员当前姓名；找不到结尾块则返回原 HTML。 */
function replaceSignatureHtml(
  html: string,
  name: string,
  signature: LetterSignatureProfile,
): string {
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(`<div id="signature-replace-root">${html}</div>`, 'text/html');
  const root = doc.getElementById('signature-replace-root');
  if (!root) return html;
  const normalizedTitle = normalizeSignatureSpaces(signature.title).trim();
  const normalizedMarker = normalizeSignatureSpaces(signature.marker).trim();
  const target = [...root.querySelectorAll('p,div')].find((element) => {
    const text = normalizeSignatureSpaces(element.textContent ?? '').replace(/\s+/g, ' ');
    return text.includes(normalizedTitle) && text.includes(normalizedMarker);
  });
  if (!target) return html;
  const holder = doc.createElement('div');
  holder.innerHTML = letterSignatureHtml(name, signature);
  const replacement = holder.firstElementChild;
  if (!replacement) return html;
  target.replaceWith(replacement);
  return root.innerHTML;
}

/** 正文还没有固定结尾时补在最后；已有则更新为当前业务员的姓名。 */
export function appendSignatureHtml(
  html: string,
  name: string,
  signature: LetterSignatureProfile = LETTER_SIGNATURE,
): string {
  if (hasSignatureMarker(html, signature)) return replaceSignatureHtml(html, name, signature);
  const cleaned = stripLegacySignoff(html);
  return `${cleaned}${cleaned ? '<p></p>' : ''}${letterSignatureHtml(name, signature)}`;
}

/**
 * 仅用于「预览」页签：把编辑器里的文字结尾补上品牌 logo 再展示。
 * 落库/发送时服务端会做同样的事（ensureSignature），这里只是让预览所见即所得。
 */
export function withSignatureLogo(
  html: string,
  signature: LetterSignatureProfile = LETTER_SIGNATURE,
): string {
  if (!signature.logoPath || !hasSignatureMarker(html, signature)) return html;
  const logoName = signature.logoPath.split('/').pop() ?? '';
  if (logoName && html.includes(logoName)) return html;
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(`<div id="signature-preview-root">${html}</div>`, 'text/html');
  const root = doc.getElementById('signature-preview-root');
  if (!root) return html;
  const title = normalizeSignatureSpaces(signature.title).trim();
  const logoSrc = signature.logoPath;
  const logoTag = `<img src="${logoSrc}" alt="${escapeSignatureText(signature.logoAlt ?? '')}" width="150" style="display:block;width:150px;height:auto;margin:4px 0">`;
  const dropEmptyBlocks = (start: Element): void => {
    let next = start.nextElementSibling;
    while (next && !normalizeSignatureSpaces(next.textContent ?? '').trim()) {
      const after = next.nextElementSibling;
      next.remove();
      next = after;
    }
  };
  // 结尾可能是「标题独占一段」，也可能整段用 <br> 连写，两种都支持（兼容 Quill 写入的 &nbsp;）
  const standalone = [...root.querySelectorAll('p,div')].find((el) => normalizeSignatureSpaces(el.textContent ?? '').trim() === title);
  if (standalone?.parentElement) {
    const holder = doc.createElement('p');
    holder.innerHTML = logoTag;
    standalone.parentElement.insertBefore(holder, standalone.nextSibling);
    dropEmptyBlocks(holder);
    return root.innerHTML;
  }
  const host = [...root.querySelectorAll('p,div')].find((el) => normalizeSignatureSpaces(el.textContent ?? '').includes(title));
  if (host) {
    const normalizedInner = normalizeSignatureSpaces(host.innerHTML);
    host.innerHTML = normalizedInner.includes(`${title}<br>`)
      ? normalizedInner.replace(`${title}<br>`, `${title}<br>${logoTag}<br>`)
      : normalizedInner.replace(title, `${title}<br>${logoTag}`);
    dropEmptyBlocks(host);
    return root.innerHTML;
  }
  return html;
}

export const DEFAULT_LETTER_SUBJECT = '{{company}} — {{industry}} introduction';

/** 新写开发信时的项目默认模板：优先读取品牌包配置的默认主题与模板，否则使用通用中性配置。 */
export function defaultLetterTemplateForProject(project?: ProjectSignatureSource | null): { subject: string; content: string } {
  const customSubject = project?.brandProfile?.defaultLetterSubject?.trim();
  const customTemplate = project?.brandProfile?.defaultLetterTemplate?.trim();
  if (customSubject || customTemplate) {
    return {
      subject: customSubject || DEFAULT_LETTER_SUBJECT,
      content: customTemplate || DEFAULT_LETTER_TEMPLATE,
    };
  }
  const companyName = String(project?.companyName || project?.name || 'our team').trim();
  return {
    subject: DEFAULT_LETTER_SUBJECT,
    content: `<p>Hi {{firstName}},</p>
<p>I came across {{company}} and noticed your focus on {{industry}}.</p>
<p>At ${escapeSignatureText(companyName)}, we support customers with products and services related to your market.</p>
<p>Would it be useful if I sent over a few options that could fit your current range?</p>`,
  };
}

/* ---------------------------- 其它 ---------------------------- */

export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 20;

/** 邮箱格式（与后端校验一致，宽松以兼容各类企业邮箱） */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ---------------------------- 客户附件 ---------------------------- */

/** 附件大小上限（与后端 env.MAX_ATTACHMENT_SIZE 一致，前端提前拦截给出友好提示） */
export const MAX_ATTACHMENT_SIZE = 15 * 1024 * 1024;
