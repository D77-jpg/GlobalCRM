/**
 * 开发信固定结尾（公司统一签名）
 * ------------------------------------------------------------------
 * 结尾不允许每个业务员各写一套，统一由服务端追加：
 *   第一行  当前使用账号的姓名（个人发件邮箱显示名 → 登录账号姓名 → 项目署名）
 *   第二行  固定职位与公司
 *   固定联系方式、站点与资质行
 *
 * 三条约束：
 *  1. 生成稿在逐项核验阶段就写入纯文本签名，`knowledgeReview.bodyHash` 因此包含签名；
 *     保存成 HTML 草稿时再把同一段换成 HTML 版，`contentText` 必须与纯文本版逐字一致，
 *     否则审核页会误报「内容已变化」。
 *  2. `safeMailHtml` 只放行排版类标签（img 会被剥离），所以签名只用文字 + `<hr>` 还原版式。
 *  3. 已经带签名（含 {SIGNATURE_MARKER}）的内容不重复追加。
 */
import env from '../config/env';
import { createHash } from 'node:crypto';
import { inlineRaster } from './mail-security';
import { BRAND_LOGO_PATH, BRAND_LOGO_PNG_BASE64 } from '../constants/brand-logo';
import { IRONHUE_LOGO_PATH, IRONHUE_LOGO_PNG_BASE64 } from '../constants/ironhue-logo';
import { escapeHtml, htmlToPlainText } from '../utils/text';
import type { SendMailAttachment } from './mailer.service';

export interface LetterSignature {
  /** 固定职位行：同一项目的业务员对外统一使用 */
  title: string;
  /** 固定联系方式 / 站点 / 资质行 */
  lines: string[];
  /** null = 该项目不使用图片 logo；undefined = 使用默认品牌 logo */
  logoPath?: string | null;
  logoAlt?: string;
  /** 可选：用于识别正文是否已经带签名；默认取最后一行 */
  marker?: string;
}

/** 默认签名：Genesis 项目。其他项目由 project-profile 解析后传入。 */
export const LETTER_SIGNATURE: LetterSignature = {
  title: 'Sales Manager, Genesis (Xiamen) Bags Co., Ltd.',
  lines: [
    'Genesis Bags · Custom Packaging Manufacturer · Xiamen· Where Packaging Begins',
    'WhatsApp +86 153 0600 1357 · sales@genesisbags.com',
    'genesisbags.com · genesisgroup.en.alibaba.com',
    'Gold Supplier on Alibaba.com since 2014 · ISO 9001 / FSC® / BSCI Certified',
  ],
  logoAlt: 'Genesis Packaging',
};

/** 正文里出现这一行就认为已经带了固定结尾，不再追加 */
export const SIGNATURE_MARKER = LETTER_SIGNATURE.marker ?? LETTER_SIGNATURE.lines[LETTER_SIGNATURE.lines.length - 1];

const SIGNOFF_LINE = /^(?:(?:best|kind|warm|many)(?:\s+(?:regards|wishes|thanks))?|regards|sincerely|thanks)[,.!\s]*$/i;
const PLACEHOLDER_ONLY = /^\{\{\s*(?:senderName|companyName|companyWebsite|senderEmail)\s*\}\}$/i;

/** 账号名常常是全大写（CARLOS）：对外署名转成正常大小写，缩写（ISO/USA）保持原样 */
const tidySignatureName = (value: string) => value
  .split(/\s+/)
  .map((token) => (/^[A-Z]{4,}$/.test(token) ? token[0] + token.slice(1).toLowerCase() : token))
  .join(' ');

/** 结尾第一行：优先当前账号姓名，其次项目署名，最后兜底 */
export function signatureName(preferred?: string | null, fallback?: string | null): string {
  const first = (preferred ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (first) return tidySignatureName(first);
  const second = (fallback ?? '').replace(/[\r\n]+/g, ' ').trim();
  return second ? tidySignatureName(second) : 'Sales Team';
}

/** 纯文本版签名（生成稿 / contentText / 邮件 text 部分） */
export function renderSignatureText(name: string, signature: LetterSignature = LETTER_SIGNATURE): string {
  return [signatureName(name), signature.title, '', ...signature.lines].join('\n');
}

/** 统一把富文本编辑器（Quill/TipTap）写入的 &nbsp; 与不间断空格归一化为普通空格，便于稳定识别签名。 */
const normalizeSignatureSpaces = (value: string) => value
  .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
  .replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000]/g, ' ')
  .replace(/[ \t]+/g, ' ');

export function hasSignature(text: string, signature: LetterSignature = LETTER_SIGNATURE): boolean {
  const marker = normalizeSignatureSpaces(signature.marker ?? signature.lines[signature.lines.length - 1] ?? signature.title).trim();
  const normalizedRaw = normalizeSignatureSpaces(text);
  if (normalizedRaw.includes(marker)) return true;
  const normalizedPlain = normalizeSignatureSpaces(htmlToPlainText(text));
  if (normalizedPlain.includes(marker)) return true;
  const normalizedTitle = normalizeSignatureSpaces(signature.title).trim();
  return Boolean(normalizedTitle) && normalizedPlain.includes(normalizedTitle)
    && signature.lines.some((line) => {
      const normalizedLine = normalizeSignatureSpaces(line).trim();
      return Boolean(normalizedLine) && normalizedPlain.includes(normalizedLine);
    });
}

/** 品牌 logo 的对外地址；关闭 SIGNATURE_LOGO 或项目不使用 logo 时为空（只输出文字签名） */
export function signatureLogoUrl(signature: LetterSignature = LETTER_SIGNATURE): string {
  if (!env.SIGNATURE_LOGO) return '';
  const path = signature.logoPath === null ? '' : signature.logoPath ?? BRAND_LOGO_PATH;
  return path ? `${env.publicBaseUrl}${path}` : '';
}

const INLINE_BRAND_LOGOS = [
  {
    path: BRAND_LOGO_PATH,
    cid: 'genesis-logo@globalcrm.inline',
    filename: 'genesis-logo.png',
    contentType: 'image/png',
    buffer: Buffer.from(BRAND_LOGO_PNG_BASE64, 'base64'),
  },
  {
    path: IRONHUE_LOGO_PATH,
    cid: 'ironhue-logo@globalcrm.inline',
    filename: 'ironhue-logo.png',
    contentType: 'image/png',
    buffer: Buffer.from(IRONHUE_LOGO_PNG_BASE64, 'base64'),
  },
] as const;

/**
 * 外发邮件前把签名里的本站品牌 logo（/api/brand/*.png 或任意 host + /api/brand/*.png）
 * 替换为 MIME CID 内联附件（src="cid:..."）。
 *
 * 这样收件人客户端（Foxmail / Outlook / Gmail / Apple Mail 等）无需回调 CRM 服务器
 * 或放行外部图片，即可稳定展示签名 logo；而 CRM 内部预览仍保留原 HTTP URL。
 */
export function embedInlineBrandLogos(html: string, allowInlineRaster = false): {
  html: string;
  inlineAttachments: SendMailAttachment[];
} {
  if (!html || !/<img\b/i.test(html)) return { html, inlineAttachments: [] };
  const attached = new Map<string, SendMailAttachment>();
  const rewritten = html.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? '').trim();
    if (!src || src.startsWith('cid:')) return tag;
    for (const logo of INLINE_BRAND_LOGOS) {
      const matchesPath = src === logo.path
        || (src.endsWith(logo.path) && /^https?:\/\/[^/\s]+/i.test(src));
      if (!matchesPath) continue;
      if (!attached.has(logo.cid)) {
        attached.set(logo.cid, {
          filename: logo.filename,
          content: logo.buffer,
          contentType: logo.contentType,
          cid: logo.cid,
          contentDisposition: 'inline',
        });
      }
      return tag.replace(/\bsrc\s*=\s*(?:"[^"]*"|'[^']*')/i, `src="cid:${logo.cid}"`);
    }
    const image = allowInlineRaster ? inlineRaster(src) : undefined;
    if (image) {
      const hash = createHash('sha256').update(image.bytes).digest('hex').slice(0, 24);
      const cid = `product-${hash}@globalcrm.invalid`;
      attached.set(cid, {
        filename: `product-${hash}.${image.type}`, content: image.bytes,
        contentType: image.contentType, cid, contentDisposition: 'inline',
      });
      return tag.replace(/\bsrc\s*=\s*(?:"[^"]*"|'[^']*')/i, `src="cid:${cid}"`);
    }
    return tag;
  });
  return { html: rewritten, inlineAttachments: [...attached.values()] };
}

/**
 * HTML 版签名。
 * 注意：htmlToPlainText(renderSignatureHtml(n)) === renderSignatureText(n)，改动时保持成立。
 */
export function renderSignatureHtml(name: string, signature: LetterSignature = LETTER_SIGNATURE): string {
  const who = escapeHtml(signatureName(name));
  const lines = signature.lines.map((line) => escapeHtml(line)).join('<br>');
  const logoUrl = signatureLogoUrl(signature);
  const logo = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(signature.logoAlt ?? 'Company logo')}" width="160" style="display:block;border:0;width:160px;height:auto;margin:6px 0">`
    : '';
  return `<div style="margin-top:14px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6">`
    + `<strong>${who}</strong><br>${escapeHtml(signature.title)}<br>${logo}<br>${lines}</div>`;
}

/** 把正文里的固定签名切出来（名字取签名块第一行），没有签名时 body 原样返回；若误含多套固定签名也会一并去重。 */
export function splitSignatureText(text: string, signature: LetterSignature = LETTER_SIGNATURE): { body: string; name?: string } {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  const normLines = rawLines.map((line) => normalizeSignatureSpaces(line).trim());
  const normalizedTitle = normalizeSignatureSpaces(signature.title).trim();
  let cutIndex = normLines.indexOf(normalizedTitle);
  if (cutIndex < 1) {
    // 兜底：若职位行缺失但尾部连续出现固定签名联系方式行，同样剥离
    const normalizedSigLines = new Set(signature.lines.map((line) => normalizeSignatureSpaces(line).trim()).filter(Boolean));
    const firstSigLine = normLines.findIndex((line) => normalizedSigLines.has(line));
    if (firstSigLine < 0) return { body: rawLines.join('\n').trim() };
    let cut = firstSigLine;
    while (cut > 0 && !normLines[cut - 1]) cut--;
    return { body: rawLines.slice(0, cut).join('\n').trim() };
  }
  const lastTitleIndex = normLines.lastIndexOf(normalizedTitle);
  const name = normalizeSignatureSpaces(rawLines[lastTitleIndex - 1] ?? '').trim()
    || normalizeSignatureSpaces(rawLines[cutIndex - 1] ?? '').trim();
  let cut = cutIndex - 1;
  while (cut > 0 && !normLines[cut - 1]) cut--;
  return { body: rawLines.slice(0, cut).join('\n').trim(), name: name || undefined };
}

/**
 * 正文 + 固定签名 → 邮件 HTML。
 * 纯文本正文转义后用 <br> 保留换行；签名用 HTML 版，两者之间隔一个空行。
 */
export function renderLetterContent(bodyText: string, fallbackName: string, signature: LetterSignature = LETTER_SIGNATURE, replaceSigner = false): string {
  const { body, name } = splitSignatureText(bodyText, signature);
  const signer = replaceSigner ? signatureName(fallbackName) : name || signatureName(fallbackName);
  const paragraphs = body ? `<p>${escapeHtml(body).replace(/\r?\n/g, '<br>')}</p><br>` : '';
  return `${paragraphs}${renderSignatureHtml(signer, signature)}`;
}

/**
 * 去掉正文尾部已有的签名（固定格式或模型自己写的 `Best regards,` 落款），返回纯正文。
 * `known` 传入企业名、邮箱、网站等，避免把落款里的这些行当成正文。
 */
export function stripSignatureText(text: string, known: readonly (string | undefined)[] = [], signature: LetterSignature = LETTER_SIGNATURE): string {
  const lines = splitSignatureText(text, signature).body.split('\n');
  const extras = new Set([...known, ...signature.lines].map((value) => (value ?? '').trim()).filter(Boolean));
  const isContact = (line: string) => extras.has(line)
    || /^(?:www\.|https?:\/\/|[^@\s]+@[^@\s]+\.[a-z]{2,})/i.test(line)
    || /\b(?:co\.?,?\s*ltd|limited|inc\.?|llc|gmbh|corp\.?)\b/i.test(line);
  const isNameLike = (line: string) => line.split(/\s+/).length <= 4 && !/[.!?]$/.test(line) && !isContact(line);

  // 有落款词时，把它后面跟着的姓名 / 公司 / 邮箱 / 网址整段一起切掉
  let cut = -1;
  for (let index = lines.length - 1; index >= 0; index--) {
    if (SIGNOFF_LINE.test(lines[index].trim())) { cut = index; break; }
  }
  if (cut >= 0 && lines.slice(cut + 1).map((line) => line.trim()).filter(Boolean).every((line) => isContact(line) || isNameLike(line))) {
    while (cut > 0 && !lines[cut - 1].trim()) cut--;
    return lines.slice(0, cut).join('\n').trim();
  }

  // 没有落款词时：剥掉「联系方式 + 姓名」组成的尾巴（老草稿常见：姓名 / 公司 / 网址），
  // 但要求这一串里至少有一行是明确的联系方式，避免把正文最后一句当成签名删掉。
  const trailing: string[] = [];
  let index = lines.length - 1;
  while (index >= 0) {
    const line = lines[index].trim();
    if (!line) { trailing.push(''); index--; continue; }
    if (isContact(line) || isNameLike(line)) { trailing.push(line); index--; continue; }
    break;
  }
  const hasContact = trailing.some((line) => line && isContact(line));
  if (!hasContact) return lines.join('\n').trim();
  return lines.slice(0, index + 1).join('\n').trim();
}

/**
 * 去掉模板自带的老式落款（`Best,` + 署名 + 公司 + 网址），避免和固定结尾重复出现两次。
 * 富文本编辑器会把落款拆成多个段落（`<p>Best regards,</p><p>Genesis Admin</p>…`），
 * 所以按「最后一个段落」反复剥，直到不再变化；姓名单行只在已经剥掉落款/联系方式后才允许删。
 */
export function stripTrailingSignoff(content: string): string {
  let current = content;
  let sawStrong = false;
  for (let guard = 0; guard < 12; guard++) {
    const result = stripLastSignoffBlock(current, sawStrong);
    if (!result) break;
    current = result.html;
    sawStrong = sawStrong || result.strong;
  }
  return current;
}

function stripLastSignoffBlock(content: string, sawStrong: boolean): { html: string; strong: boolean } | undefined {
  const match = content.match(/(<(?:p|div)[^>]*>)((?:(?!<\/p>|<\/div>)[\s\S])*)(<\/p>|<\/div>)\s*$/i);
  if (!match || match.index === undefined) return undefined;
  const lines = match[2]
    .split(/<br\s*\/?>/i)
    .map((line) => line.replace(/<[^>]+>/g, '').trim())
    .filter(Boolean);
  if (!lines.length || lines.length > 8) return undefined;
  const contact = (line: string) => PLACEHOLDER_ONLY.test(line)
    || /^(?:www\.|https?:\/\/|[^@\s]+@)/i.test(line)
    || /\b(?:co\.?,?\s*ltd|limited|inc\.?|llc|gmbh|corp\.?)\b/i.test(line);
  const nameLike = (line: string) => !contact(line) && line.split(/\s+/).length <= 4 && !/[.!?]$/.test(line) && !/\d/.test(line);
  // 落款词、纯联系方式、或（已剥过落款/联系方式之后的）姓名单行都算结尾的一部分
  const isSignoff = SIGNOFF_LINE.test(lines[0]);
  const allContact = lines.every(contact);
  const singleName = lines.length === 1 && nameLike(lines[0]) && sawStrong;
  if (!isSignoff && !allContact && !singleName) return undefined;
  return { html: content.slice(0, match.index).trim(), strong: isSignoff || allContact };
}

/**
 * 保证正文带固定结尾。
 * - 正文里还没有结尾：HTML 正文补 HTML 版（带 logo），纯文本正文补纯文本版；
 * - 正文里已有编辑器写入的文字结尾（没有 logo/分隔线）：升级成 HTML 版，
 *   纯文本保持不变，避免审核哈希与已保存正文不一致。
 */
export function ensureSignature(content: string, name: string, signature: LetterSignature = LETTER_SIGNATURE, replaceSigner = false): string {
  if (hasSignature(content, signature)) {
    const marker = normalizeSignatureSpaces(signature.marker ?? signature.lines[signature.lines.length - 1] ?? signature.title).trim();
    const normalizedPlain = normalizeSignatureSpaces(htmlToPlainText(content));
    const markerOccurrences = marker ? normalizedPlain.split(marker).length - 1 : 0;
    const expectedLogo = signatureLogoUrl(signature);
    const hasExpectedLogo = !expectedLogo || content.includes(expectedLogo) || /\/api\/brand\/[^"'<>]+\.(?:png|jpg|jpeg|webp)/i.test(content);
    if (hasExpectedLogo && markerOccurrences === 1 && !replaceSigner) return content;
    const text = htmlToPlainText(content);
    const { body, name: signerFromBody } = splitSignatureText(text, signature);
    // 真正发送时以当前操作账号为准，旧草稿里的落款需要跟随当前业务员更新。
    const signer = replaceSigner ? signatureName(name) : signerFromBody || signatureName(name);
    // 老草稿里可能还留着「姓名 / 公司 / 网址」这类旧落款，先剥掉再补固定结尾
    const cleanBody = stripSignatureText(body, [], signature);
    // 用单个换行衔接，和编辑器里「每段一行」的排版保持一致，纯文本不增加空行
    const bodyHtml = cleanBody ? `${escapeHtml(cleanBody).replace(/\r?\n/g, '<br>')}<br>` : '';
    return `${bodyHtml}${renderSignatureHtml(signer, signature)}`;
  }
  const signer = signatureName(name);
  // 纯文本正文保持纯文本：不引入标签，否则会被当成 HTML 邮件并挂上追踪像素
  if (!/<[a-z!/][^>]*>/i.test(content)) {
    const body = stripSignatureText(content, [], signature);
    return body ? `${body}\n\n${renderSignatureText(signer, signature)}` : renderSignatureText(signer, signature);
  }
  return `${stripTrailingSignoff(content)}<br>${renderSignatureHtml(signer, signature)}`;
}
