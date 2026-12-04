/**
 * Axios 客户端
 * ------------------------------------------------------------------
 * - 自动附带 Bearer Token
 * - 自动解包 { success, data, meta } → 直接返回 data
 * - 401 统一处理：清除登录态并跳转登录页
 * - 把后端错误转换成 ApiClientError（带 code / status / 字段级 details）
 */
import axios, {
  type AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';
import type { ApiErrorBody, ApiErrorDetail, ApiResponse, ErrorCode } from '@/types';
import { STORAGE_KEYS } from '@/constants';
import { removeStorage } from './utils';
import { retryAfterMilliseconds } from './polling-delay';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';
const CSRF_COOKIE_NAME = 'cdlm_csrf';

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const value = part.trim();
    if (value.startsWith(prefix)) {
      try {
        return decodeURIComponent(value.slice(prefix.length));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** 统一的客户端错误类型 */
export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR';
  readonly details: ApiErrorDetail[];
  readonly isCancel: boolean;
  readonly retryAfterMs: number;

  constructor(message: string, status: number, code: ErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR', details: ApiErrorDetail[] = [], retryAfterMs = 0) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.isCancel = false;
    this.retryAfterMs = retryAfterMs;
  }

  /** 取某个字段的错误信息，用于表单逐项提示 */
  fieldError(field: string): string | undefined {
    const hit = this.details.find((d) => {
      const path = d.path ?? d.field ?? '';
      return path === field || path.endsWith(`.${field}`);
    });
    return hit?.message;
  }
}

/** 401 时的回调，由 auth store 注册（避免 api 层直接依赖 store 造成循环引用） */
let unauthorizedHandler: (() => void) | null = null;
let projectScope: string | undefined;

export function setRequestProjectScope(projectId?: string): void {
  projectScope = projectId;
}
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export const http: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60_000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

/* ---------------------------- 请求拦截 ---------------------------- */
http.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const method = (config.method ?? 'get').toLowerCase();
  if (!['get', 'head', 'options'].includes(method)) {
    const csrf = readCookie(CSRF_COOKIE_NAME);
    if (csrf) config.headers.set('X-CSRF-Token', csrf);
  }
  if (projectScope && !config.headers.has('X-Project-Id')) config.headers.set('X-Project-Id', projectScope);
  return config;
}, undefined, { synchronous: true });

/* ---------------------------- 响应拦截 ---------------------------- */
let refreshPromise: Promise<void> | null = null;

function refreshSession(): Promise<void> {
  if (!refreshPromise) {
    const csrf = readCookie(CSRF_COOKIE_NAME);
    refreshPromise = axios
      .post(
        `${API_BASE_URL}/auth/refresh`,
        {},
        {
          withCredentials: true,
          headers: csrf ? { 'X-CSRF-Token': csrf } : undefined,
        },
      )
      .then(() => undefined)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

http.interceptors.response.use(
  (response) => {
    // 二进制响应（Excel 下载）直接透传，不做解包
    if (response.config.responseType === 'blob') return response;

    const body = response.data as ApiResponse<unknown> | undefined;
    if (body && typeof body === 'object' && 'success' in body) {
      if (body.success) {
        // 直接解包：调用方拿到的就是后端 data 字段
        // （meta 里的 delivered / dryRun 等信息，后端已同时放在 data 内，无需额外透传）
        response.data = body.data;
      } else {
        const error = body.error as ApiErrorBody;
        return Promise.reject(
          new ApiClientError(error.message, response.status, error.code, error.details ?? []),
        );
      }
    }
    return response;
  },
  async (error: AxiosError<ApiFailureLike>) => {
    if (axios.isCancel(error)) {
      const cancelled = new ApiClientError('请求已取消', 0, 'UNKNOWN_ERROR');
      (cancelled as { isCancel: boolean }).isCancel = true;
      return Promise.reject(cancelled);
    }

    const status = error.response?.status ?? 0;
    const payload = error.response?.data;
    const config = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    const requestUrl = config?.url ?? '';

    // 访问令牌过期时静默刷新一次；登录/刷新/登出本身失败不进入刷新循环。
    if (
      status === 401
      && config
      && !config._retry
      && !requestUrl.includes('/auth/login')
      && !requestUrl.includes('/auth/refresh')
      && !requestUrl.includes('/auth/logout')
    ) {
      config._retry = true;
      try {
        await refreshSession();
        return http.request(config);
      } catch {
        // fall through to the normal 401 handling below
      }
    }

    // 401：登录态失效（refresh 也失败）
    if (status === 401) {
      removeStorage(STORAGE_KEYS.token);
      unauthorizedHandler?.();
    }

    if (!error.response) {
      return Promise.reject(
        new ApiClientError(
          error.code === 'ECONNABORTED'
            ? '请求超时，请检查网络或后端服务是否已启动'
            : '无法连接到服务器，请确认后端已启动（npm run dev:server）',
          status,
          'NETWORK_ERROR',
        ),
      );
    }

    const apiError = payload?.error;
    return Promise.reject(
      new ApiClientError(
        apiError?.message ?? `请求失败（HTTP ${status}）`,
        status,
        (apiError?.code ?? 'UNKNOWN_ERROR') as ErrorCode,
        apiError?.details ?? [],
        retryAfterMilliseconds(error.response.headers['retry-after']),
      ),
    );
  },
);

interface ApiFailureLike {
  success?: false;
  error?: ApiErrorBody;
}

/* ---------------------------- 语义化请求方法 ---------------------------- */

const inflightGets = new Map<string, Promise<unknown>>();

function getDedupeKey(url: string, config?: AxiosRequestConfig): string | null {
  // Never dedupe aborted/custom-signal or custom-responseType requests
  if (config?.signal || (config?.responseType && config.responseType !== 'json')) return null;
  const projectId = projectScope ?? '';
  const params = config?.params ? JSON.stringify(config.params) : '';
  return `${projectId}|${url}|${params}`;
}

/** 请求结果统一为解包后的 data（相同并发 GET 自动去重，避免重复瀑布请求） */
export async function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const key = getDedupeKey(url, config);
  if (key && inflightGets.has(key)) {
    return inflightGets.get(key) as Promise<T>;
  }
  const req = http
    .get<unknown, { data: T }>(url, config)
    .then((response) => response.data as T)
    .finally(() => {
      if (key) inflightGets.delete(key);
    });
  if (key) inflightGets.set(key, req);
  return req;
}

export async function apiPost<T>(url: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> {
  const response = await http.post<unknown, { data: T }>(url, body, config);
  return response.data as T;
}

export async function apiPut<T>(url: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> {
  const response = await http.put<unknown, { data: T }>(url, body, config);
  return response.data as T;
}

export async function apiPatch<T>(url: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> {
  const response = await http.patch<unknown, { data: T }>(url, body, config);
  return response.data as T;
}

export async function apiDelete<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await http.delete<unknown, { data: T }>(url, config);
  return response.data as T;
}

/** 下载结果：二进制内容 + 后端建议的文件名 */
export interface DownloadResult {
  blob: Blob;
  filename: string | null;
}

/** 从 Content-Disposition 中解析文件名，优先取 filename*（UTF-8，兼容中文） */
export function parseFilename(disposition?: string): string | null {
  if (!disposition) return null;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return utf8Match[1].trim().replace(/^"|"$/g, '');
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(disposition);
  return plainMatch?.[1]?.trim() ?? null;
}

/**
 * 下载二进制文件（xlsx）。
 * 后端出错时返回的是 JSON，这里检测 content-type 并转换成 ApiClientError。
 */
export async function apiDownload(url: string, config?: AxiosRequestConfig): Promise<DownloadResult> {
  const response = await http.get<Blob>(url, { ...config, responseType: 'blob' });
  const blob = response.data;

  if (blob.type.includes('application/json')) {
    const text = await blob.text();
    let message = '下载失败：响应内容无法解析';
    let code: ErrorCode | 'UNKNOWN_ERROR' = 'UNKNOWN_ERROR';
    let details: ApiErrorDetail[] = [];
    try {
      const parsed = JSON.parse(text) as { error?: ApiErrorBody };
      if (parsed.error) {
        message = parsed.error.message;
        code = parsed.error.code;
        details = parsed.error.details ?? [];
      }
    } catch {
      /* 保留默认提示 */
    }
    throw new ApiClientError(message, response.status, code, details);
  }

  const raw = response.headers['content-disposition'] ?? response.headers['Content-Disposition'];
  return { blob, filename: parseFilename(typeof raw === 'string' ? raw : undefined) };
}

function humanizeRawErrorMessage(raw: string, fallback: string): string {
  const text = raw.trim();
  if (!text) return fallback;
  if (/^(failed to fetch|network error|load failed|networkerror|err_network)/i.test(text)) {
    return '网络连接中断或服务暂时繁忙，请稍后重试';
  }
  if (/timeout of \d+ms exceeded|econnaborted|etimedout|request timed out/i.test(text)) {
    return '请求响应超时，请稍后重试';
  }
  if (/request failed with status code 5\d\d|502 bad gateway|503 service unavailable|504 gateway/i.test(text)) {
    return '服务暂时繁忙，请稍后重试';
  }
  if (/request failed with status code 429/i.test(text)) {
    return '当前操作过于频繁，请稍后重试';
  }
  if (/unexpected token ['"<]|is not valid json/i.test(text)) {
    return '服务正在重启或暂时不可用，请稍后刷新重试';
  }
  return text;
}

/** 把错误对象转换成给用户看的中文提示 */
export function toErrorMessage(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (error instanceof ApiClientError) return humanizeRawErrorMessage(error.message || '', fallback);
  if (error instanceof Error) return humanizeRawErrorMessage(error.message || '', fallback);
  if (typeof error === 'string' && error.length > 0) return humanizeRawErrorMessage(error, fallback);
  return fallback;
}
