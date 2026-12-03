import * as React from 'react';
import { Columns2, FileText, Image as ImageIcon, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface BilingualParagraph {
  src: string;
  zh: string;
}

export interface MailTranslationResult {
  subject?: string;
  body: string;
  paragraphs?: BilingualParagraph[];
  provider?: 'cache' | 'free' | 'index' | 'ai';
}

const BRAND_LOGO_URL_RE = /(?:https?:\/\/[^"'\s)]+)?(\/api\/brand\/(?:genesis|ironhue)-logo\.png)/gi;
const BULLET_LINE_RE = /^(?:[-•*–—]\s+|\d+[.)]\s+)/;
const SIGNATURE_LINE_RE = /(?:^|\b)(?:sales manager|genesis bags|genesis \(xiamen\)|ironhue|velaturo|whatsapp\s*\+|gold supplier on alibaba|where packaging begins|iso\s*9001|bsci certified|www\.[a-z0-9.-]+\.[a-z]{2,})/i;

export function isMostlyChinese(text: string): boolean {
  const cleaned = (text || '').replace(/[\s\d.,!?;:'"()\-_/@#%&*+=$€£¥[\]{}<>|\\~`]/g, '');
  if (!cleaned) return true;
  const cjk = (cleaned.match(/[\u4e00-\u9fff]/g) ?? []).length;
  return cjk / cleaned.length >= 0.45;
}

export function normalizeBrandLogoUrls(html: string): string {
  if (!html) return html;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return html.replace(BRAND_LOGO_URL_RE, (_full, relPath: string) => `${origin}${relPath}`);
}

function extractBrandLogoInfo(html?: string): { src: string; alt: string } | null {
  if (!html) return null;
  const match = /<img\b[^>]*src\s*=\s*["']([^"']*\/api\/brand\/(?:genesis|ironhue)-logo\.png)["'][^>]*>/i.exec(html);
  if (!match) return null;
  const rawSrc = match[1];
  const rel = /(\/api\/brand\/(?:genesis|ironhue)-logo\.png)/i.exec(rawSrc)?.[1];
  if (!rel) return null;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const altMatch = /alt\s*=\s*["']([^"']*)["']/i.exec(match[0]);
  return { src: `${origin}${rel}`, alt: altMatch?.[1] || 'Brand Logo' };
}

export function stripMailHtmlToParagraphs(html?: string): string {
  if (!html) return '';
  return html
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function mailSrcdoc(html: string): string {
  const normalizedHtml = normalizeBrandLogoUrls(html);
  const csp = "default-src 'none'; script-src 'none'; img-src http: https: data: cid:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const style = [
    'html,body{margin:0;padding:0;background:#fff;color:#1c1917}',
    'body{padding:20px 24px;font:14.5px/1.75 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}',
    'img{max-width:100%;height:auto;border-radius:4px}',
    'table{max-width:100%;border-collapse:collapse}',
    'pre{white-space:pre-wrap}',
    'a{color:#7c2d12;font-weight:500;text-decoration:underline}',
    'blockquote{margin:10px 0;padding:4px 12px;border-left:3px solid #e7e1d7;color:#57534e}',
  ].join('');
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>${style}</style>${normalizedHtml}`;
}

export function AutoHeightMailFrame({
  html,
  title,
  className,
}: {
  html: string;
  title: string;
  className?: string;
}): React.JSX.Element {
  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = React.useState(260);

  const measure = React.useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      if (!doc) return;
      const bodyH = doc.body?.scrollHeight ?? 0;
      const docH = doc.documentElement?.scrollHeight ?? 0;
      const measured = Math.max(bodyH, docH);
      if (measured > 0) {
        setHeight(Math.min(4800, Math.max(200, measured + 28)));
      }
    } catch {
      // Fallback height
    }
  }, []);

  React.useEffect(() => {
    setHeight(260);
  }, [html]);

  return (
    <iframe
      ref={iframeRef}
      title={title}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      onLoad={() => {
        measure();
        const doc = iframeRef.current?.contentDocument;
        if (doc) {
          doc.querySelectorAll('img').forEach((img) => {
            if (!img.complete) img.addEventListener('load', measure, { once: true });
          });
        }
        setTimeout(measure, 180);
      }}
      style={{ height: `${height}px` }}
      className={cn('w-full rounded-xl border border-border bg-white transition-[height] duration-150', className)}
      srcDoc={mailSrcdoc(html)}
    />
  );
}

function fallbackParagraphPairs(plainText: string, translation: MailTranslationResult): BilingualParagraph[] {
  if (translation.paragraphs && translation.paragraphs.length > 0) {
    return translation.paragraphs;
  }
  const srcParts = plainText.replace(/\r\n/g, '\n').split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  const zhParts = translation.body.replace(/\r\n/g, '\n').split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  if (srcParts.length > 0 && srcParts.length === zhParts.length) {
    return srcParts.map((src, i) => ({ src, zh: zhParts[i] }));
  }
  return [{ src: plainText, zh: translation.body }];
}

/**
 * Separates trailing company signature lines (e.g. Sales Manager / Genesis Bags / WhatsApp / Logo)
 * so the signature renders cleanly ONCE at the bottom with the intact brand logo instead of being
 * awkwardly machine-translated into fragmented rows.
 */
function splitBodyAndSignature(pairs: BilingualParagraph[]): {
  bodyPairs: BilingualParagraph[];
  signatureLines: string[];
} {
  if (pairs.length < 2) return { bodyPairs: pairs, signatureLines: [] };

  let sigStart = -1;
  for (let i = Math.max(1, pairs.length - 4); i < pairs.length; i += 1) {
    if (SIGNATURE_LINE_RE.test(pairs[i].src)) {
      sigStart = i;
      break;
    }
  }
  if (sigStart < 0) return { bodyPairs: pairs, signatureLines: [] };

  // Also check if the last line of the preceding paragraph is the sender's name/signoff
  const bodyPairs = pairs.slice(0, sigStart);
  const signatureLines = pairs
    .slice(sigStart)
    .flatMap((p) => p.src.split('\n').map((l) => l.trim()).filter(Boolean));

  if (bodyPairs.length > 0) {
    const prev = bodyPairs[bodyPairs.length - 1];
    const srcLines = prev.src.split('\n').map((l) => l.trim()).filter(Boolean);
    const zhLines = prev.zh.split('\n').map((l) => l.trim()).filter(Boolean);
    if (srcLines.length >= 2) {
      const lastLine = srcLines[srcLines.length - 1];
      if (lastLine.length <= 36 && !/[.!?。！？]$/.test(lastLine)) {
        signatureLines.unshift(lastLine);
        bodyPairs[bodyPairs.length - 1] = {
          src: srcLines.slice(0, -1).join('\n'),
          zh: zhLines.length === srcLines.length ? zhLines.slice(0, -1).join('\n') : prev.zh,
        };
      }
    }
  }

  return { bodyPairs, signatureLines };
}

function FormattedParagraphText({ text, isZh = false }: { text: string; isZh?: boolean }): React.JSX.Element {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const isBulletBlock = lines.length > 0 && lines.every((l) => BULLET_LINE_RE.test(l));

  if (isBulletBlock) {
    return (
      <ul className="space-y-1.5 pl-1">
        {lines.map((line, idx) => (
          <li key={idx} className="flex items-start gap-2.5">
            <span className={cn('mt-[10px] h-1.5 w-1.5 shrink-0 rounded-full', isZh ? 'bg-primary/60' : 'bg-foreground/45')} />
            <span className="flex-1">{line.replace(BULLET_LINE_RE, '')}</span>
          </li>
        ))}
      </ul>
    );
  }

  // Mixed block: render prose lines and inline bullets cleanly
  const hasAnyBullet = lines.some((l) => BULLET_LINE_RE.test(l));
  if (!hasAnyBullet) {
    return <p className="whitespace-pre-wrap break-words">{text}</p>;
  }

  return (
    <div className="space-y-1.5">
      {lines.map((line, idx) =>
        BULLET_LINE_RE.test(line) ? (
          <div key={idx} className="flex items-start gap-2.5 pl-1">
            <span className={cn('mt-[10px] h-1.5 w-1.5 shrink-0 rounded-full', isZh ? 'bg-primary/60' : 'bg-foreground/45')} />
            <span className="flex-1">{line.replace(BULLET_LINE_RE, '')}</span>
          </div>
        ) : (
          <p key={idx} className="whitespace-pre-wrap break-words">{line}</p>
        ),
      )}
    </div>
  );
}

export function BilingualMailBody({
  subject,
  html,
  text,
  translation,
  translating,
  bilingualActive,
  onToggleBilingual,
  onRetryTranslate,
  translationError,
}: {
  subject: string;
  html?: string;
  text?: string;
  translation?: MailTranslationResult;
  translating: boolean;
  bilingualActive: boolean;
  onToggleBilingual: () => void;
  onRetryTranslate?: () => void;
  translationError?: string;
}): React.JSX.Element {
  const [showOriginalHtml, setShowOriginalHtml] = React.useState(false);
  const plainText = React.useMemo(
    () => (text && text.trim()) || stripMailHtmlToParagraphs(html),
    [text, html],
  );
  const brandLogo = React.useMemo(() => extractBrandLogoInfo(html), [html]);
  const hasExtraImages = Boolean(html && /<img\b/i.test(html.replace(/<img\b[^>]*\/api\/brand\/[^>]*>/gi, '')));
  const chineseOnly = React.useMemo(() => isMostlyChinese(plainText), [plainText]);

  const rawPairs = React.useMemo(
    () => (translation ? fallbackParagraphPairs(plainText, translation) : []),
    [plainText, translation],
  );
  const { bodyPairs, signatureLines } = React.useMemo(
    () => splitBodyAndSignature(rawPairs),
    [rawPairs],
  );

  if (!bilingualActive || chineseOnly) {
    return (
      <div className="space-y-2.5">
        {!chineseOnly ? (
          <div className="flex items-center justify-end">
            <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={onToggleBilingual}>
              <Columns2 className="h-3.5 w-3.5" aria-hidden />
              开启左右中英对照
            </Button>
          </div>
        ) : null}
        {html ? (
          <AutoHeightMailFrame html={html} title={`邮件正文：${subject}`} />
        ) : (
          <div className="rounded-xl border border-border bg-card px-6 py-5 text-[14.5px] leading-7 whitespace-pre-wrap break-words text-foreground">
            {plainText || '（无正文）'}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Plan A: Clean Magazine-Style Borderless Dual-Column Letter Sheet */}
      <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs">
        {/* Single Minimal Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-surface/40 px-5 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-3">
            <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              原文 · English
            </span>
            <span className="text-border">|</span>
            <span className="text-[11px] font-semibold text-primary">
              中文实时对照
            </span>
            {translating ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />翻译中…
              </span>
            ) : translation?.provider === 'free' || translation?.provider === 'cache' ? (
              <span className="text-[10.5px] text-muted-foreground/80">
                {translation.provider === 'cache' ? '已缓存' : '免 Token'}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-1">
            {html ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => setShowOriginalHtml((v) => !v)}
              >
                <ImageIcon className="h-3.5 w-3.5" aria-hidden />
                {showOriginalHtml ? '收起原 HTML' : hasExtraImages ? '查看原邮件附图' : '原 HTML 排版'}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
              onClick={onToggleBilingual}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden />
              只看原文
            </Button>
          </div>
        </div>

        {/* Clean Translated Subject Line (if non-Chinese) */}
        {translation?.subject && subject && !isMostlyChinese(subject) ? (
          <div className="grid grid-cols-1 border-b border-border/50 bg-surface/20 px-2 py-2.5 text-[13.5px] lg:grid-cols-2">
            <div className="px-4 font-semibold text-foreground">{subject}</div>
            <div className="px-4 font-medium text-primary lg:border-l lg:border-border/50">
              {translation.subject}
            </div>
          </div>
        ) : null}

        {/* Airy Borderless Dual-Column Letter Body */}
        {translationError ? (
          <div className="grid grid-cols-1 px-2 py-5 lg:grid-cols-2">
            <div className="whitespace-pre-wrap break-words px-5 text-[14.5px] leading-[1.8] text-foreground">
              {plainText || '（无正文）'}
            </div>
            <div className="flex flex-col items-start justify-center gap-2 border-t border-border/50 px-5 pt-4 text-xs text-muted-foreground lg:border-l lg:border-t-0 lg:pt-0">
              <p>暂时未能获取中文对照：{translationError}</p>
              {onRetryTranslate ? (
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onRetryTranslate}>
                  重试翻译
                </Button>
              ) : null}
            </div>
          </div>
        ) : translating && bodyPairs.length === 0 ? (
          <div className="grid grid-cols-1 px-2 py-5 lg:grid-cols-2">
            <div className="whitespace-pre-wrap break-words px-5 text-[14.5px] leading-[1.8] text-foreground">
              {plainText || '（无正文）'}
            </div>
            <div className="flex items-center gap-2 border-t border-border/50 px-5 pt-4 text-xs text-muted-foreground lg:border-l lg:border-t-0 lg:pt-0">
              <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
              <span>正在生成中文对照…</span>
            </div>
          </div>
        ) : (
          <div className="py-4">
            {bodyPairs.map((pair, idx) => (
              <div
                key={idx}
                className="group grid grid-cols-1 px-2 transition-colors hover:bg-primary/[0.03] lg:grid-cols-2"
              >
                <div className="px-5 py-2 text-[14.5px] leading-[1.82] text-foreground">
                  <FormattedParagraphText text={pair.src} />
                </div>
                <div className="px-5 py-2 text-[14.5px] leading-[1.82] text-foreground/85 lg:border-l lg:border-border/45">
                  <FormattedParagraphText text={pair.zh} isZh />
                </div>
              </div>
            ))}

            {/* Intact Brand Signature Footer (no fragmented robotic translation, real Logo preserved!) */}
            {signatureLines.length > 0 || brandLogo ? (
              <div className="mx-6 mt-4 border-t border-border/60 pt-4">
                <div className="flex flex-wrap items-center gap-4">
                  {brandLogo ? (
                    <img
                      src={brandLogo.src}
                      alt={brandLogo.alt}
                      className="h-9 w-auto max-w-[160px] object-contain"
                    />
                  ) : null}
                  {signatureLines.length > 0 ? (
                    <div className="space-y-0.5 text-[12.5px] leading-5 text-muted-foreground">
                      {signatureLines.map((line, idx) => (
                        <p key={idx} className={idx === 0 ? 'font-semibold text-foreground' : undefined}>
                          {line}
                        </p>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Optional Expandable Original HTML View */}
      {showOriginalHtml && html ? (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">原邮件 HTML 图文排版</p>
          <AutoHeightMailFrame html={html} title={`原邮件排版：${subject}`} />
        </div>
      ) : null}
    </div>
  );
}
