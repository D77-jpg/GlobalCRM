import sanitizeHtml from 'sanitize-html';
import path from 'node:path';
import env from '../config/env';
import { BRAND_LOGO_PATH } from '../constants/brand-logo';
import { IRONHUE_LOGO_PATH } from '../constants/ironhue-logo';

/** 允许出现在邮件正文里的本站品牌 logo */
export function brandLogoUrl(): string {
  return `${env.publicBaseUrl}${BRAND_LOGO_PATH}`;
}
export function ironhueLogoUrl(): string {
  return `${env.publicBaseUrl}${IRONHUE_LOGO_PATH}`;
}

export function inlineRaster(src: string) {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  if (!match || match[2].length > 64 * 1024) return undefined;
  const type = match[1];
  const contentType = 'image/' + type;
  const bytes = Buffer.from(match[2], 'base64');
  return attachmentAllowed('image.' + type, contentType, bytes, 48 * 1024)
    ? { type, contentType, bytes } : undefined;
}

/** Incoming mail keeps the original brand-only image policy. Authored replies may also contain bounded raster bytes. */
function stripUnexpectedImages(html: string, allowInlineRaster: boolean): string {
  const allowed = new Map([
    [BRAND_LOGO_PATH, brandLogoUrl()],
    [IRONHUE_LOGO_PATH, ironhueLogoUrl()],
  ]);
  let inlineBytes = 0;
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = /src\s*=\s*"([^"]*)"/i.exec(tag)?.[1] ?? /src\s*=\s*'([^']*)'/i.exec(tag)?.[1] ?? '';
    // 前端编辑器里用同源相对路径（/api/brand/...）方便预览，发送前统一换成公网绝对地址；
    // 历史邮件若带有旧域名/旧端口的同路径品牌 logo，也一并归一化到当前站点地址，避免迁移后裂图。
    for (const [relative, absolute] of allowed) {
      if (src === absolute) return tag;
      if (src === relative || src.endsWith(relative)) {
        return tag.replace(/src\s*=\s*("[^"]*"|'[^']*')/i, `src="${absolute}"`);
      }
    }
    const embedded = allowInlineRaster ? inlineRaster(src) : undefined;
    if (!embedded || inlineBytes + embedded.bytes.length > 96 * 1024) return '';
    inlineBytes += embedded.bytes.length;
    return tag;
  });
}

export function safeMailHtml(html: string, { allowInlineRaster = false }: { allowInlineRaster?: boolean } = {}): string {
  const sanitized = sanitizeHtml(html, {
    allowedTags: ['p', 'br', 'div', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'blockquote', 'pre', 'code', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'h1', 'h2', 'h3', 'hr', 'a', 'img'],
    allowedAttributes: {
      a: ['href', 'title', 'rel', 'data-no-track'], img: ['src', 'alt', 'width', 'height'], '*': ['style'],
      ...(allowInlineRaster ? { table: ['border', 'cellpadding', 'cellspacing'] } : {}),
    },
    allowedStyles: { '*': {
      color: [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i, /^[a-z]+$/i],
      'background-color': [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i, /^[a-z]+$/i],
      'text-align': [/^(left|right|center|justify)$/],
      'font-family': [/^[a-z0-9\s,'"_-]+$/i],
      'font-size': [/^\d{1,3}(px|pt|em|rem|%)$/],
      'line-height': [/^\d{1,3}(\.\d+)?(px|pt|em|rem|%)?$/],
      'margin-bottom': [/^\d{1,3}(px|pt|em|rem)$/],
    } },
    allowedSchemes: ['https', 'http', 'mailto'],
    ...(allowInlineRaster ? {
      allowedSchemesByTag: { img: ['https', 'http', 'data'] },
      transformTags: { table: () => ({ tagName: 'table', attribs: { border: '1', cellpadding: '6', cellspacing: '0' } }) },
    } : {}),
    allowProtocolRelative: false,
    // Only inert typography styles; no CSS URLs, forms or scripts.
  });
  return stripUnexpectedImages(sanitized, allowInlineRaster);
}

export function normalizeSubject(subject: string): string {
  return subject.replace(/^(\s*(re|fw|fwd|回复|答复|转发)\s*[:：]\s*)+/i, '').trim().toLowerCase();
}

export function attachmentAllowed(name: string, mime: string, data: Buffer, limit: number): boolean {
  if (!data.length || data.length > limit || /[\\/\x00-\x1f\x7f]/.test(name) || name === '..') return false;
  const ext = path.extname(name).toLowerCase();
  if(ext==='.docx')return mime==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'&&data.length>4&&data.subarray(0,4).equals(Buffer.from([80,75,3,4]));
  if (ext === '.xlsx') return mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' && data.length > 4 && data.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]));
  if (ext === '.txt') return mime === 'text/plain' && !data.includes(0);
  if (ext === '.csv') return (mime === 'text/csv' || mime === 'text/plain' || mime === 'application/csv' || mime === 'application/vnd.ms-excel') && !data.includes(0);
  if (ext === '.pdf') return mime === 'application/pdf' && data.subarray(0, 5).toString() === '%PDF-';
  if (ext === '.png') return mime === 'image/png' && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (ext === '.jpg' || ext === '.jpeg') return mime === 'image/jpeg' && data[0] === 255 && data[1] === 216 && data[2] === 255;
  if (ext === '.webp') return mime === 'image/webp' && data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

// Error messages from network libraries may contain credentials/server responses.
// Only allow a fixed vocabulary to reach persistence, APIs or logs.
export function mailError(error: unknown, protocol: 'SMTP' | 'IMAP' | 'POP3'): string {
  const e = error as { code?: string; authenticationFailed?: boolean };
  if (e?.code === 'MAIL_EGRESS_DNS') return `${protocol} 服务器域名暂时无法解析`;
  if (e?.code === 'MAIL_EGRESS_BLOCKED') return `${protocol} 需要可解析的公网地址及标准邮件端口`;
  if (e?.code === 'POP3_UIDL_UNSUPPORTED') return 'POP3 服务器不支持 UIDL，无法可靠地去重同步';
  if (e?.code === 'POP3_RESPONSE_TOO_LARGE') return 'POP3 响应或邮件过大，已停止本轮同步';
  if (e?.code === 'EAUTH' || e?.authenticationFailed) return `${protocol} 身份验证失败，请检查账号和邮箱密码／授权码`;
  if (e?.code === 'ECONNREFUSED' || e?.code === 'ENOTFOUND' || e?.code === 'EDNS') return `${protocol} 无法连接，请检查服务器和端口`;
  if (e?.code === 'ETIMEDOUT' || e?.code === 'ESOCKET') return `${protocol} 连接中断或超时`;
  return `${protocol} 操作失败，请检查配置或稍后重试`;
}
