import './tenant-setup';
/**
 * Customer 模型
 * ------------------------------------------------------------------
 * 客户主档。字段覆盖 Excel 导入模板：
 * 姓名 / 公司 / 邮箱 / 手机号 / 职位 / 行业 / 地址 / 备注 / 状态
 * 另外扩展了官网、国家、客户等级、标签等外贸场景常用字段。
 */
import { Schema, model, Types, type HydratedDocument, type Model } from 'mongoose';
import {
  CUSTOMER_PRIORITY,
  CUSTOMER_SOURCE,
  CUSTOMER_STATUS,
  type CustomerPriority,
  type CustomerSource,
  type CustomerStatus,
} from '../constants';

export interface ICustomer {
  organizationId?: Types.ObjectId;
  globalSiteSource?:boolean;
  globalSiteLastInquiryAt?:Date;
  globalSiteLastSiteName?:string;
  globalSiteLastPageUrl?:string;
  /** 所属项目空间 */
  projectId: Types.ObjectId;
  archivedAt?: Date;
  archivedBy?: Types.ObjectId;
  publicPoolEnteredAt?: Date;
  ownerAssignedAt?: Date;
  /** 姓名 / 联系人（必填） */
  name: string;
  /** 公司名称 */
  company?: string;
  /** 邮箱 */
  email?: string;
  /** 手机号 / 电话 */
  phone?: string;
  /** 职位 */
  title?: string;
  /** 行业 */
  industry?: string;
  /** 地址 */
  address?: string;
  /** 国家 / 地区 */
  country?: string;
  /** 买家所在 IANA 时区（如 America/New_York、Europe/Berlin）；未填时按国家/地址推断 */
  timezone?: string;
  /** 备选联系人（如从官网/Hunter 发现的品牌或采购负责人，不覆盖主邮箱） */
  alternateContacts?: {
    name?: string;
    email: string;
    title?: string;
    roleCategory?: 'brand' | 'procurement' | 'other';
    source: string;
    confidence?: number;
    discoveredAt?: Date;
  }[];
  /** 官网 */
  website?: string;
  /** 客户等级，例如 A / B / C */
  grade?: string;
  /** 备注 */
  notes?: string;
  /* ---------- 联系渠道（Email / Phone 之外） ---------- */
  /** WhatsApp（可存手机号或完整链接） */
  whatsapp?: string;
  /** Skype 账号 */
  skype?: string;
  /** LinkedIn（完整 URL 或用户名） */
  linkedin?: string;
  /** Facebook（完整 URL 或用户名） */
  facebook?: string;
  /** Instagram（完整 URL 或用户名） */
  instagram?: string;
  /* ---------- 客户产品 / 需求信息 ---------- */
  /** 感兴趣产品 */
  interestedProducts?: string;
  /** 产品型号 */
  productModel?: string;
  /** 产品分类 */
  productCategory?: string;
  /** 预计采购数量 */
  expectedQuantity?: string;
  /** 目标价格 */
  targetPrice?: string;
  /** 客户可接受 / 关注的 MOQ */
  moq?: string;
  /** 客户需求备注 */
  requirementNotes?: string;
  /** 销售流程状态（8 段，见 constants.CUSTOMER_STATUS） */
  status: CustomerStatus;
  /** 数据来源：manual 手工录入 / excel 导入 / seed 初始化 */
  source: CustomerSource;
  /** 业务来源（客户从哪个渠道来），自由字符串，与 source 溯源字段区分 */
  leadSource?: string;
  /** 跟进优先级：high / medium / low（与 grade 客户等级是不同维度，新客户默认 medium） */
  priority?: CustomerPriority;
  /** 成交意向评分（0-100，支持规则或人工校准） */
  intentScore?: number;
  /** 轻量样品追踪状态 */
  sampleStatus?: 'none' | 'requested' | 'making' | 'sent' | 'approved';
  /** 自定义标签 */
  tags: string[];
  /** 已发送开发信数量（反范式计数，随开发信增删同步维护） */
  letterCount: number;
  /** 开发信跟进：已发到第几封（0=还没发，1..3=第 N 封已发） */
  outreachStep?: number;
  /** 本轮开发的起点（第 1 封开发信发出时间） */
  outreachStartedAt?: Date;
  /** 最近一封开发信发出时间（用于判定客户是否已回复） */
  outreachLastAt?: Date;
  /** 客户最近一次回复开发信的时间（有回复就停止跟进） */
  outreachRepliedAt?: Date;
  /** 三次开发无回复、判定弃用的时间 */
  outreachAbandonedAt?: Date;
  /** Idempotent queue side effects; internal, excluded from customer DTOs. */
  mailEffectIds?: Types.ObjectId[];
  /** Agent 确认创建的幂等键；内部字段，不进入客户 DTO。 */
  agentCreationKey?: string;
  /* ---------- 集成外部引用（Integration API v1） ---------- */
  /**
   * 外部来源系统（如 autoforce）。与 externalId 组成业务唯一键
   * (projectId, externalSystem, externalId)，保证线索交接幂等。
   * 邮箱只是「可能重复」的辅助条件，不能作为幂等键。
   */
  externalSystem?: string;
  /** 外部稳定主键（如 lead:<id>），由来源系统分配，禁止复用邮箱 */
  externalId?: string;
  /** 关联的海关公司；由海关数据匹配或人工确认后写入 */
  customsCompanyId?: Types.ObjectId;
  /** 海关公司匹配置信度 0 到 1 */
  customsMatchConfidence?: number;
  /** 海关公司匹配确认时间 */
  customsMatchedAt?: Date;
  /** 最近一次发送开发信的时间 */
  lastContactAt?: Date;
  /** 负责人（引用 User）；单用户环境下可留空 */
  ownerId?: Types.ObjectId;
  /** 下一次跟进时间 */
  nextFollowUpAt?: Date;
  /** 创建人 */
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICustomerMethods {
  /** 是否已离开「待开发」状态（即已进入销售流程） */
  isDeveloped(): boolean;
}

export type CustomerDocument = HydratedDocument<ICustomer, ICustomerMethods>;
export type CustomerModel = Model<ICustomer, {}, ICustomerMethods>;

const CustomerSchema = new Schema<ICustomer, CustomerModel, ICustomerMethods>(
  {
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    archivedAt: { type: Date, select: false },
    archivedBy: { type: Schema.Types.ObjectId, ref: 'User', select: false },
    publicPoolEnteredAt: { type: Date, select: false },
    ownerAssignedAt: { type: Date, select: false },
    name: {
      type: String,
      required: [true, '客户姓名为必填项'],
      trim: true,
      maxlength: [120, '客户姓名不能超过 120 个字符'],
      index: true,
    },
    company: { type: String, trim: true, maxlength: 200, index: true },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 200,
      // 允许为空（有些客户只有电话），非空时做格式校验
      // 索引在文件末尾用 partial + unique 显式声明，这里不能再写 index: true（会重复）
      validate: {
        validator: (v?: string) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v),
        message: '邮箱格式不正确',
      },
    },
    phone: { type: String, trim: true, maxlength: 60 },
    title: { type: String, trim: true, maxlength: 120 },
    industry: { type: String, trim: true, maxlength: 120, index: true },
    address: { type: String, trim: true, maxlength: 500 },
    country: { type: String, trim: true, maxlength: 120 },
    timezone: { type: String, trim: true, maxlength: 80 },
    alternateContacts: {
      type: [{
        name: { type: String, trim: true, maxlength: 120 },
        email: { type: String, trim: true, lowercase: true, maxlength: 200, required: true },
        title: { type: String, trim: true, maxlength: 120 },
        roleCategory: { type: String, enum: ['brand', 'procurement', 'other'], default: 'other' },
        source: { type: String, trim: true, maxlength: 60, required: true },
        confidence: { type: Number, min: 0, max: 100 },
        discoveredAt: { type: Date, default: Date.now },
      }],
      default: undefined,
    },
    website: { type: String, trim: true, maxlength: 300 },
    grade: { type: String, trim: true, maxlength: 20 },
    notes: { type: String, trim: true, maxlength: 5000 },
    // 联系渠道（Email / Phone 之外）
    whatsapp: { type: String, trim: true, maxlength: 200 },
    skype: { type: String, trim: true, maxlength: 200 },
    linkedin: { type: String, trim: true, maxlength: 300 },
    facebook: { type: String, trim: true, maxlength: 300 },
    instagram: { type: String, trim: true, maxlength: 300 },
    // 客户产品 / 需求信息
    interestedProducts: { type: String, trim: true, maxlength: 500 },
    productModel: { type: String, trim: true, maxlength: 200 },
    productCategory: { type: String, trim: true, maxlength: 200 },
    expectedQuantity: { type: String, trim: true, maxlength: 120 },
    targetPrice: { type: String, trim: true, maxlength: 120 },
    moq: { type: String, trim: true, maxlength: 120 },
    requirementNotes: { type: String, trim: true, maxlength: 5000 },
    status: {
      type: String,
      enum: { values: CUSTOMER_STATUS, message: '客户状态取值非法' },
      default: 'pending',
      index: true,
    },
    source: {
      type: String,
      enum: { values: CUSTOMER_SOURCE, message: '客户来源取值非法' },
      default: 'manual',
    },
    globalSiteSource: { type: Boolean, index: true },
    globalSiteLastInquiryAt: Date,
    globalSiteLastSiteName: String,
    globalSiteLastPageUrl: String,
    // 业务来源：自由字符串（兼容历史自定义值），不设 enum
    leadSource: { type: String, trim: true, maxlength: 120 },
    priority: {
      type: String,
      enum: { values: CUSTOMER_PRIORITY, message: '客户优先级取值非法' },
      default: 'medium',
      index: true,
    },
    intentScore: { type: Number, min: 0, max: 100 },
    sampleStatus: { type: String, enum: ['none', 'requested', 'making', 'sent', 'approved'], default: 'none' },
    tags: {
      type: [String],
      default: [],
      validate: {
        validator: (v: string[]) => v.length <= 30,
        message: '标签数量不能超过 30 个',
      },
    },
    letterCount: { type: Number, default: 0, min: 0 },
    outreachStep: { type: Number, default: 0, min: 0, max: 3 },
    outreachStartedAt: { type: Date },
    outreachLastAt: { type: Date, index: true },
    outreachRepliedAt: { type: Date },
    outreachAbandonedAt: { type: Date, index: true },
    mailEffectIds: { type: [Schema.Types.ObjectId], select: false, default: undefined },
    agentCreationKey: { type: String, select: false, maxlength: 160 },
    // 集成外部引用：与 projectId 组成业务唯一键（下方 partial unique 索引）
    externalSystem: { type: String, trim: true, maxlength: 60 },
    externalId: { type: String, trim: true, maxlength: 160 },
    customsCompanyId: { type: Schema.Types.ObjectId, ref: 'CustomsCompany', index: true },
    customsMatchConfidence: { type: Number, min: 0, max: 1 },
    customsMatchedAt: { type: Date },
    lastContactAt: { type: Date },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    nextFollowUpAt: { type: Date, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret._id;
        delete ret.mailEffectIds;
        return ret;
      },
    },
  },
);

const activeQueries = ['find', 'findOne', 'countDocuments', 'distinct', 'findOneAndUpdate', 'updateOne', 'updateMany'] as const;
for (const method of activeQueries) {
  CustomerSchema.pre(method, function activeCustomers(next) {
    if (!Object.hasOwn(this.getFilter(), 'archivedAt')) this.where({ archivedAt: null });
    next();
  });
}
CustomerSchema.pre('aggregate', function activeCustomers(next) {
  this.pipeline().unshift({ $match: { archivedAt: null } });
  next();
});

CustomerSchema.index({ projectId: 1, archivedAt: -1, _id: -1 }, {
  name: 'customer_recycle_bin', partialFilterExpression: { archivedAt: { $type: 'date' } },
});
CustomerSchema.index({ organizationId: 1, projectId: 1, publicPoolEnteredAt: -1, _id: -1 }, {
  name: 'customer_public_pool', partialFilterExpression: { publicPoolEnteredAt: { $type: 'date' } },
});

// 组合索引：状态 + 更新时间倒序（列表页最常见的查询）
CustomerSchema.index({ projectId: 1, status: 1, updatedAt: -1 });
// 全文索引：姓名 / 公司 / 邮箱 / 行业，供后端 $text 搜索兜底
CustomerSchema.index({ name: 'text', company: 'text', email: 'text', industry: 'text' });
// 邮箱唯一性：仅在填写了邮箱时生效（sparse + partial），
// 同时承担 email 字段的单列索引职责
CustomerSchema.index(
  { projectId: 1, email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string', $gt: '' } } },
);
CustomerSchema.index(
  { projectId: 1, agentCreationKey: 1 },
  { unique: true, partialFilterExpression: { agentCreationKey: { $type: 'string', $gt: '' } } },
);
// 集成幂等业务键：(projectId, externalSystem, externalId) 唯一；
// 仅当两个字段都非空时生效，不影响 CRM 原生手工客户。
CustomerSchema.index(
  { projectId: 1, externalSystem: 1, externalId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      externalSystem: { $type: 'string', $gt: '' },
      externalId: { $type: 'string', $gt: '' },
    },
  },
);

CustomerSchema.methods.isDeveloped = function isDeveloped(this: CustomerDocument): boolean {
  // 语义升级：只要离开「待开发」即视为已开发（兼容旧的 developed 判定）
  return this.status !== 'pending';
};

export const Customer = model<ICustomer, CustomerModel>('Customer', CustomerSchema);
export default Customer;
