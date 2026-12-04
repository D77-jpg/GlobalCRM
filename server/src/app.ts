import { mountOAuth } from './services/oauth-provider';
/**
 * Express 应用装配
 * ------------------------------------------------------------------
 * 只负责「中间件 + 路由」的组合，不监听端口（便于测试时直接 import app）。
 */
import fs from 'node:fs';
import path from 'node:path';
import express, { type Application } from 'express';
import { captureError } from './services/error-monitor.service';
import { httpMetricsMiddleware, renderMetrics } from './services/metrics.service';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { rateLimit } from 'express-rate-limit';

import env from './config/env';
import { createLogger, safeLog } from './config/logger';
import { ApiError } from './utils/ApiError';
import apiRoutes from './routes';
import { PRODUCT_NAME } from './constants/brand';
import { errorHandler, notFoundHandler } from './middleware/error.middleware';
import { requestIdMiddleware } from './middleware/request-id.middleware';

const logger = createLogger('app');

function isPrivateNetworkHostname(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (normalized === 'localhost' || normalized === '::1') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) return true;

  const octets = normalized.split('.').map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return octets[0] === 10
    || octets[0] === 127
    || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
    || (octets[0] === 192 && octets[1] === 168);
}

function isAllowedCorsOrigin(origin: string): boolean {
  if (env.corsOrigins.includes('*') || env.corsOrigins.includes(origin)) return true;
  if (!env.CORS_ALLOW_PRIVATE_NETWORK) return false;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
    return env.corsLanPorts.includes(port) && isPrivateNetworkHostname(url.hostname);
  } catch {
    return false;
  }
}

/** CORS 白名单校验：未配置的来源一律拒绝（同源请求 origin 为 undefined，放行） */
const corsOptions: cors.CorsOptions = {
  origin(origin, callback) {
    if (!origin) {
      callback(null, true);
      return;
    }
    if (isAllowedCorsOrigin(origin)) {
      callback(null, true);
      return;
    }
    callback(ApiError.forbidden('来源未被允许跨域访问'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Project-Id', 'X-CSRF-Token', 'If-Match'],
  exposedHeaders: ['X-Project-Id', 'X-Request-Id', 'ETag'],
  maxAge: 86400,
};

/** 全局限流：单 IP、按配置窗口的请求上限（默认 600 次/分钟） */
const apiLimiter = rateLimit({
  windowMs: env.API_RATE_LIMIT_WINDOW_MS,
  max: env.API_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  // 健康检查不计入限流
  skip: (req) => req.originalUrl.startsWith('/api/health'),
  handler: (_req, _res, next) => next(ApiError.tooManyRequests()),
});

export function createApp(): Application {
  const app = express();
  const crmCors = cors(corsOptions);

  if (env.isProd && env.isSelfHosted && !env.COOKIE_SECURE) {
    logger.warn('当前以团队自用模式（self_hosted）且 COOKIE_SECURE=false 运行，仅限受信任局域网 HTTP 访问；如对外开放请启用 HTTPS 并设 COOKIE_SECURE=true');
  }

  // 反向代理（nginx 等）场景下正确识别协议与客户端 IP
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(requestIdMiddleware);
  app.use((req, res, next) => {
    const start = performance.now();
    const logSuccess = !req.path.startsWith('/api/health') && !req.path.startsWith('/api/tracking/');
    res.once('finish', () => {
      const status = res.statusCode;
      if (res.locals.apiErrorCode || (status < 400 && !logSuccess)) return;
      const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
      const requestId = res.locals.requestId as string;
      if (status >= 400) {
        const route = typeof req.route?.path === 'string' ? req.route.path : undefined;
        captureError(undefined, { status, requestId, method: req.method, route });
      }
      safeLog(level, 'http', { status, requestId, durationMs: performance.now() - start });
    });
    next();
  });
  if (env.METRICS_ENABLED) app.use(httpMetricsMiddleware);

  /* ---------- 安全与基础中间件 ---------- */
  app.use(
    helmet({
      // 纯 API 服务，不需要 CSP
      contentSecurityPolicy: false,
      // 允许浏览器跨源下载 xlsx 文件
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  mountOAuth(app);
  // Tracking is a token-only public resource loaded by external mail clients.
  // It returns no CRM data, so it must not be rejected by the CRM UI CORS list.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (req.headers['access-control-request-private-network'] === 'true' && origin && isAllowedCorsOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    return req.path.startsWith('/api/tracking/') || req.path.startsWith('/api/channels/whatsapp/webhook/')
      ? next()
      : crmCors(req, res, next);
  });
  app.use(compression({ filter: (req, res) => !String(res.getHeader('Content-Type') ?? '').startsWith('text/event-stream') && compression.filter(req, res) }));

  /* ---------- 请求体解析（按路由分层额度） ----------
   * 普通 API 默认上限 2MB，防止全局 25MB 放大内存/DoS 风险；
   * 仅上传与导入相关路由显式放宽到 25MB（Excel 导入、base64 附件、项目图片、知识库文档）。
   */
  const largeBodyJson = express.json({ limit: '25mb' });
  const largeBodyUrl = express.urlencoded({ extended: true, limit: '25mb' });
  const webhookBodyJson = express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  });
  const defaultBodyJson = express.json({ limit: '2mb' });
  const defaultBodyUrl = express.urlencoded({ extended: true, limit: '2mb' });
  const LARGE_BODY_ROUTE = /^\/api\/(?:customers\/import|customers\/[^/]+\/attachments|attachments|knowledge|customs\/import|prospecting\/import|projects|agent\/playbooks|fulfillment\/invoices\/[a-fA-F0-9]{24}\/payments\/?$)/;
  app.use((req, res, next) => (
    req.path.startsWith('/api/channels/whatsapp/webhook/')
      ? webhookBodyJson
      : LARGE_BODY_ROUTE.test(req.path) ? largeBodyJson : defaultBodyJson
  )(req, res, next));
  app.use((req, res, next) => (LARGE_BODY_ROUTE.test(req.path) ? largeBodyUrl : defaultBodyUrl)(req, res, next));

  /* ---------- 路由 ---------- */
  app.use('/api', apiLimiter, apiRoutes);
  if (env.METRICS_ENABLED) {
    app.get('/api/metrics', apiLimiter, (req, res, next) => {
      const configuredToken = process.env.METRICS_TOKEN?.trim();
      const authHeader = req.get('authorization') ?? '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const headerToken = req.get('x-metrics-token')?.trim() ?? '';
      const remote = (req.ip ?? req.socket?.remoteAddress ?? '').replace(/^::ffff:/, '');
      const isLoopback = remote === '127.0.0.1' || remote === '::1';
      if (configuredToken) {
        if (bearer !== configuredToken && headerToken !== configuredToken) {
          return next(ApiError.forbidden('监控指标访问未授权'));
        }
      } else if (!isLoopback && process.env.METRICS_ALLOW_PUBLIC !== 'true') {
        return next(ApiError.forbidden('监控指标仅允许本机或配置 METRICS_TOKEN 访问'));
      }
      res.type('text/plain; version=0.0.4; charset=utf-8').send(renderMetrics());
    });
  }

  // 单机桌面版模式：当显式配置 STATIC_WEB_DIR 时直接由本机 Express 托管已构建前端
  const staticWebDir = process.env.STATIC_WEB_DIR?.trim();
  const staticIndexFile = staticWebDir ? path.join(staticWebDir, 'index.html') : '';
  if (staticWebDir && fs.existsSync(staticIndexFile)) {
    app.use(express.static(staticWebDir, { index: 'index.html', maxAge: '1d' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/oidc')) {
        next();
        return;
      }
      res.sendFile(staticIndexFile);
    });
  } else {
    // 根路径只返回最小版本提示，不暴露运行环境细节
    app.get('/', (_req, res) => {
      res.json({
        success: true,
        data: {
          name: `${PRODUCT_NAME} API`,
          version: '3.2.2',
          docs: '/api/health',
        },
      });
    });
  }

  /* ---------- 404 与错误处理（必须放最后） ---------- */
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export default createApp;
