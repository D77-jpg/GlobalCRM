/**
 * 环境变量加载与校验
 * ------------------------------------------------------------------
 * 使用 zod 在进程启动阶段一次性校验所有必要配置，
 * 避免运行到一半才发现 .env 缺失导致的诡异错误。
 */
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';
import { parseAllowedInternalOrigins, resolveDeploymentProfile } from './edition';

// 允许在任意工作目录下启动（npm --prefix 场景）
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const booleanish = z
  .string()
  .transform((v) => ['1', 'true', 'yes', 'on'].includes(v.trim().toLowerCase()));

export const envSchema = z.object({
  GLOBALSITE_ATTACHMENT_ORIGINS: z.string().default(''),
  GLOBALSITE_ALLOW_LOCAL: booleanish.default(false),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Deployment environment. NODE_ENV controls Node/runtime behavior; APP_ENV names dev/staging/prod. */
  APP_ENV: z.enum(['development', 'staging', 'production']).optional(),
  /** Deployment edition: saas (commercial multi-tenant default) or self_hosted (internal team / LAN). */
  CRM_EDITION: z.enum(['saas', 'self_hosted']).default('saas'),
  /** Comma-separated exact origins allowed for internal AI gateways when CRM_EDITION=self_hosted (e.g. http://host.docker.internal:7863). */
  AI_ALLOWED_INTERNAL_ORIGINS: z.string().default(''),
  /** Exact base URL of a relay to the official DeepSeek API. Protocol selection only. */
  DEEPSEEK_RELAY_BASE_URL: z.string().default(''),
  /** Optional override for plan quota hard enforcement (defaults to true in saas, false in self_hosted). */
  ENFORCE_PLAN_LIMITS: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    booleanish.optional(),
  ),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(5000),
  /** Per-IP API rate limit; load/soak tests may raise this in an isolated environment. */
  API_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  API_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(600),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  /** Public frontend URL used in password-reset emails; falls back to CORS_ORIGIN. */
  APP_BASE_URL: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().url('APP_BASE_URL 格式不正确').optional(),
  ),
  CORS_ALLOW_PRIVATE_NETWORK: booleanish.default(false),
  CORS_LAN_PORTS: z.string().default('5173,4173'),

  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/cdlm'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET 至少需要 32 个字符'),
  /** @deprecated 仅保留旧环境文件兼容；新部署请使用 JWT_ACCESS_EXPIRES_IN。 */
  JWT_EXPIRES_IN: z.string().default('7d'),
  /** Browser access cookie lifetime; refresh sessions cover the longer-lived login. */
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  /** Set true when the CRM is served over HTTPS; production defaults to secure cookies below. */
  COOKIE_SECURE: booleanish.default(false),

  ADMIN_USERNAME: z.string().min(1).default('admin'),
  ADMIN_PASSWORD: z.string().min(10, 'ADMIN_PASSWORD 至少需要 10 个字符'),
  ADMIN_DISPLAY_NAME: z.string().default('GlobalCRM Admin'),
  /** Optional email address assigned to the bootstrap administrator. */
  ADMIN_EMAIL: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().email('ADMIN_EMAIL 格式不正确').optional(),
  ),
  /** Default organization created for a single-tenant / first deployment. */
  DEFAULT_ORGANIZATION_NAME: z.string().default('Default Organization'),
  DEFAULT_ORGANIZATION_SLUG: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).default('default'),

  /** API and worker are separate processes in production; keep API loops off there. */
  RUN_BACKGROUND_JOBS: booleanish.default(true),
  WORKER_HEALTH_PORT: z.coerce.number().int().positive().default(5100),
  SAMPLE_TRACKING_17TRACK_TOKEN: z.string().trim().default(''),
  SAMPLE_TRACKING_PROJECT_IDS: z.string().trim().default(''),

  /** Attachment storage: local disk for development or S3-compatible object storage. */
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  S3_ENDPOINT: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().url().optional(),
  ),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default(''),
  S3_ACCESS_KEY_ID: z.string().default(''),
  S3_SECRET_ACCESS_KEY: z.string().default(''),
  S3_FORCE_PATH_STYLE: booleanish.default(true),

  /** Prometheus-style metrics endpoint is disabled only when explicitly turned off. */
  METRICS_ENABLED: booleanish.default(true),

  MAIL_TRANSPORT: z.enum(['mock', 'smtp']).default('mock'),
  MAIL_FROM: z.string().default('Genesis (Xiamen) Bags Co., Ltd. <sales@genesisgroup.cn>'),
  /** 按 Project.mailProfileKey 配置独立邮箱；JSON 中的密码仅存在服务端环境变量。 */
  PROJECT_MAIL_CONFIGS_JSON: z.string().default('{}'),
  /** 收件人可访问的 CRM 公网地址，仅用于生成邮件追踪 URL。 */
  TRACKING_BASE_URL: z.string().url().default('http://localhost:5000'),
  /** 邮件里引用的静态资源（品牌 logo）使用的公网地址；留空则复用 TRACKING_BASE_URL。 */
  PUBLIC_BASE_URL: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().url().optional(),
  ),
  /** 关闭后开发信结尾只输出文字签名，不引用 logo 图片。 */
  SIGNATURE_LOGO: booleanish.default(true),
  /** 官网被 WAF 拦截时，是否用无头浏览器兜底抓取（需要安装 playwright）。 */
  WEBSITE_BROWSER_FETCH: booleanish.default(false),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: booleanish.default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_REQUIRE_TLS: booleanish.default(true),
  /** 用户邮箱授权码的 AES-GCM 主密钥；未配置时兼容使用 JWT_SECRET 派生密钥。 */
  MAIL_CREDENTIAL_ENCRYPTION_KEY: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().min(32, 'MAIL_CREDENTIAL_ENCRYPTION_KEY 至少需要 32 个字符').optional(),
  ),
  IMAP_ENABLED: booleanish.default(false),
  IMAP_HOST: z.string().optional(),
  IMAP_PORT: z.coerce.number().int().min(1).max(65535).default(993),
  IMAP_USER: z.string().optional(),
  IMAP_PASSWORD: z.string().optional(),
  IMAP_SECURE: booleanish.default(true),
  IMAP_MAILBOX: z.string().min(1).default('INBOX'),
  IMAP_SYNC_INTERVAL_MS: z.coerce.number().int().min(10000).default(60000),
  IMAP_MAX_MESSAGE_SIZE: z.coerce.number().int().min(1024).max(50 * 1024 * 1024).default(25 * 1024 * 1024),
  MAIL_WORKER_INTERVAL_MS: z.coerce.number().int().min(100).default(2000),
  MAIL_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  MAIL_RETRY_DELAY_MS: z.coerce.number().int().min(100).default(30000),

  /** Agent 默认使用 mock，显式切到 openai 后才会读取服务端密钥。 */
  AI_PROVIDER: z.enum(['mock', 'openai']).default('mock'),
  AI_MEMORY_EXTRACTION_ENABLED: booleanish.default(false),
  AI_CONTROLLED_CHAT_ENABLED: booleanish.default(false),
  DEAL_BRIEFING_ENABLED: booleanish.default(false),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().min(1).default('gpt-5.6-luna'),
  OPENAI_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(180000).default(75000),
  AI_MAX_TOOL_CALLS: z.coerce.number().int().min(1).max(12).default(6),
  /** 单次送入模型的字符预算；超长历史会优先保留最新内容并记录截断。 */
  AI_MAX_INPUT_CHARS: z.coerce.number().int().min(4000).max(500000).default(60000),
  /** CRM 自身的每用户每日保护额度，不替代 OpenAI 项目级限额。 */
  AI_DAILY_RUN_LIMIT: z.coerce.number().int().min(1).max(10000).default(100),
  AI_DAILY_TOKEN_LIMIT: z.coerce.number().int().min(1000).max(100000000).default(500000),
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(256).max(32768).default(3000),
  /** 邮件/开发信/社媒中英对照翻译引擎；free = 零 Token 免费机器翻译（失败回退 AI），index = Index-Translate，ai = 现有主模型。 */
  TRANSLATE_PROVIDER: z.enum(['free', 'ai', 'index']).default('free'),
  TRANSLATE_BASE_URL: z.string().url().default('https://index-translate.bilibili.com/v1'),
  TRANSLATE_MODEL: z.string().min(1).default('Index-Translate-35B-A3B'),
  TRANSLATE_API_KEY: z.string().optional(),
  TRANSLATE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
  /** 按每百万 token 的美元成本估算；默认 0 表示尚未配置价格。 */
  AI_INPUT_USD_PER_1M_TOKENS: z.coerce.number().min(0).default(0),
  AI_OUTPUT_USD_PER_1M_TOKENS: z.coerce.number().min(0).default(0),

  COMPANY_NAME: z.string().default('Genesis (Xiamen) Bags Co., Ltd.'),
  COMPANY_WEBSITE: z.string().default('https://www.genesisbags.com'),
  COMPANY_MOQ: z.string().default('100 pcs'),
  SENDER_NAME: z.string().default('Genesis Sales Team'),

  /** 客户附件本地存储目录（默认 server/uploads，已在 .gitignore 忽略） */
  UPLOAD_DIR: z.string().default(path.resolve(__dirname, '../../uploads')),
  /** 单个客户附件大小上限（字节），默认 15MB */
  MAX_ATTACHMENT_SIZE: z.coerce.number().int().positive().default(15 * 1024 * 1024),
});

const unsafeSecrets = new Set([
  'password', 'password123', 'admin123', 'changeme', 'change-me', 'default',
  'secret', 'jwt-secret', 'your-secret-key', 'your-jwt-secret',
]);

function strongSecret(value: string, minimum: number): boolean {
  const trimmed = value.trim();
  return trimmed.length >= minimum && trimmed === value &&
    !unsafeSecrets.has(trimmed.toLowerCase()) &&
    !/(placeholder|example|changeme|password|default|secret-key|123456)/i.test(trimmed) &&
    new Set(trimmed).size >= 12;
}

/** Exported separately so production startup policy can be tested without loading process env. */
export function validateProductionSecrets(input: {
  NODE_ENV: string;
  JWT_SECRET: string;
  ADMIN_PASSWORD: string;
  MAIL_CREDENTIAL_ENCRYPTION_KEY?: string;
}): string[] {
  if (input.NODE_ENV !== 'production') return [];
  const errors: string[] = [];
  if (!strongSecret(input.JWT_SECRET, 32)) errors.push('JWT_SECRET 必须是至少 32 字符的非默认随机值');
  if (!strongSecret(input.ADMIN_PASSWORD, 16)) errors.push('ADMIN_PASSWORD 必须是至少 16 字符的非默认随机值');
  if (!input.MAIL_CREDENTIAL_ENCRYPTION_KEY || !strongSecret(input.MAIL_CREDENTIAL_ENCRYPTION_KEY, 32)) {
    errors.push('MAIL_CREDENTIAL_ENCRYPTION_KEY 必须是独立的至少 32 字符的非默认随机值');
  } else if (input.MAIL_CREDENTIAL_ENCRYPTION_KEY === input.JWT_SECRET || input.MAIL_CREDENTIAL_ENCRYPTION_KEY === input.ADMIN_PASSWORD) {
    errors.push('MAIL_CREDENTIAL_ENCRYPTION_KEY 不得与其他密钥相同');
  }
  return errors;
}

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // 直接把 zod 的路径 + 原因打印出来，方便定位是哪一条配置写错了
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n');
  // eslint-disable-next-line no-console
  console.error(`[env] 环境变量校验失败：\n${details}`);
  process.exit(1);
}

const raw = parsed.data;
const productionErrors = validateProductionSecrets(raw);
if (productionErrors.length) {
  // Never include supplied secret values in startup diagnostics.
  console.error(`[env] 生产环境配置不安全：\n${productionErrors.join('\n')}`);
  process.exit(1);
}

const appEnv = raw.APP_ENV ?? (raw.NODE_ENV === 'production' ? 'production' : 'development');
const aiAllowedInternalOrigins = raw.CRM_EDITION === 'self_hosted'
  ? parseAllowedInternalOrigins(raw.AI_ALLOWED_INTERNAL_ORIGINS)
  : [];
const deployment = resolveDeploymentProfile({
  edition: raw.CRM_EDITION,
  allowedInternalOrigins: aiAllowedInternalOrigins,
  enforcePlanLimitsOverride: raw.ENFORCE_PLAN_LIMITS,
});

export const env = {
  ...raw,
  appEnv,
  isProd: raw.NODE_ENV === 'production',
  isDev: raw.NODE_ENV === 'development',
  isSelfHosted: raw.CRM_EDITION === 'self_hosted',
  aiAllowedInternalOrigins,
  enforcePlanLimits: deployment.features.enforcePlanLimits,
  deployment,
  /** CORS 白名单数组 */
  corsOrigins: raw.CORS_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  /** 允许访问 CRM 的局域网前端端口；只在 CORS_ALLOW_PRIVATE_NETWORK=true 时生效。 */
  corsLanPorts: raw.CORS_LAN_PORTS.split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0 && value <= 65535),
  /** SMTP 配置是否完整（显式 smtp 模式配置不完整时返回失败） */
  smtpConfigured: Boolean(raw.MAIL_TRANSPORT === 'smtp' && raw.SMTP_HOST && raw.SMTP_USER && raw.SMTP_PASS),
  /** 只用于服务端状态判断；任何 API 都不得返回 OPENAI_API_KEY。 */
  aiConfigured: raw.AI_PROVIDER === 'mock' || Boolean(raw.OPENAI_API_KEY),
  /** 邮件静态资源（品牌 logo）的对外根地址。 */
  publicBaseUrl: (raw.PUBLIC_BASE_URL || raw.TRACKING_BASE_URL).replace(/\/+$/, ''),
} as const;

export type Env = typeof env;
export default env;
