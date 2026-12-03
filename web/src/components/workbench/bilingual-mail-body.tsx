import * as React from 'react';
import { Columns2, FileText, Image as ImageIcon, Languages, Loader2 } from 'lucide-react';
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

export function isMostlyChinese(text: string): boolean {
  const cleaned = (text || '').replace(/[\s\d.,!?;:'"()\-_/@#%&*+=$€£¥[\]{}<>|\\~`]/g, '');
  if (!cleaned) return true;
  const cjk = (cleaned.match(/[\u4e00-\u9fff]/g) ?? []).length;
  return cjk / cleaned.length >= 0.45;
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
  const csp = "default-src 'none'; script-src 'none'; img-src http: https: data: cid:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const style = [
    'html,body{margin:0;padding:0;background:#fff;color:#1c1917}',
    'body{padding:20px 22px;font:14.5px/1.75 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}',
    'img{max-width:100%;height:auto;border-radius:4px}',
    'table{max-width:100%;border-collapse:collapse}',
    'pre{white-space:pre-wrap}',
    'a{color:#7c2d12;font-weight:500;text-decoration:underline}',
    'blockquote{margin:10px 0;padding:4px 12px;border-left:3px solid #e7e1d7;color:#57534e}',
  ].join('');
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>${style}</style>${html}`;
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
      // Fallback height if browser restricts measurement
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
  const hasInlineImages = Boolean(html && /<img\b/i.test(html));
  const chineseOnly = React.useMemo(() => isMostlyChinese(plainText), [plainText]);

  const pairs = React.useMemo(
    () => (translation ? fallbackParagraphPairs(plainText, translation) : []),
    [plainText, translation],
  );

  const providerHint =
    translation?.provider === 'free'
      ? '免 Token 翻译'
      : translation?.provider === 'cache'
        ? '已缓存 · 0 消耗'
        : translation?.provider === 'index'
          ? '独立翻译引擎'
          : translation?.provider === 'ai'
            ? 'AI 精译'
            : null;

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
          <div className="rounded-xl border border-border bg-background/80 px-5 py-4 text-[14.5px] leading-7 whitespace-pre-wrap break-words text-foreground">
            {plainText || '（无正文）'}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Side-by-side Bilingual Editorial Frame */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/80 px-4 py-2 text-xs">
          <div className="flex items-center gap-2">
            <Languages className="h-3.5 w-3.5 text-primary" aria-hidden />
            <span className="font-semibold text-foreground">左右实时中英对照</span>
            {translating ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />正在翻译…
              </span>
            ) : providerHint ? (
              <span className="rounded-full border border-border/80 bg-background px-2 py-0.5 text-[10px] text-muted-foreground">
                {providerHint}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5">
            {html ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => setShowOriginalHtml((v) => !v)}
              >
                <ImageIcon className="h-3.5 w-3.5" aria-hidden />
                {showOriginalHtml ? '收起原排版' : hasInlineImages ? '查看原邮件含图排版' : '查看原邮件排版'}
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

        {/* Sticky Column Labels */}
        <div className="hidden grid-cols-2 border-b border-border/80 bg-muted/30 text-[11px] font-semibold tracking-wide text-muted-foreground lg:grid">
          <div className="px-4 py-1.5">ORIGINAL · 客户原文</div>
          <div className="border-l border-border/80 px-4 py-1.5">中文对照</div>
        </div>

        {/* Optional translated subject strip */}
        {translation?.subject && subject && !isMostlyChinese(subject) ? (
          <div className="grid grid-cols-1 border-b border-border/70 bg-primary/[0.03] text-[13px] lg:grid-cols-2">
            <div className="px-4 py-2.5 font-semibold text-foreground">
              <span className="mr-1.5 text-[10px] font-medium uppercase text-muted-foreground">Subject</span>
              {subject}
            </div>
            <div className="border-t border-border/60 px-4 py-2.5 font-semibold text-primary lg:border-l lg:border-t-0">
              <span className="mr-1.5 text-[10px] font-medium text-muted-foreground">主题</span>
              {translation.subject}
            </div>
          </div>
        ) : null}

        {/* Paragraph-aligned rows */}
        {translationError ? (
          <div className="grid grid-cols-1 lg:grid-cols-2">
            <div className="whitespace-pre-wrap break-words px-4 py-4 text-[14px] leading-7 text-foreground">
              {plainText || '（无正文）'}
            </div>
            <div className="flex flex-col items-start justify-center gap-2 border-t border-border/70 bg-muted/20 px-4 py-4 text-xs text-muted-foreground lg:border-l lg:border-t-0">
              <p>暂时未能获取中文对照：{translationError}</p>
              {onRetryTranslate ? (
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onRetryTranslate}>
                  重试翻译
                </Button>
              ) : null}
            </div>
          </div>
        ) : translating && pairs.length === 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-2">
            <div className="whitespace-pre-wrap break-words px-4 py-4 text-[14px] leading-7 text-foreground">
              {plainText || '（无正文）'}
            </div>
            <div className="flex items-center gap-2 border-t border-border/70 bg-muted/15 px-4 py-4 text-xs text-muted-foreground lg:border-l lg:border-t-0">
              <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
              <span>正在逐段生成中文对照…</span>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {pairs.map((pair, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 transition-colors hover:bg-primary/[0.035] lg:grid-cols-2"
              >
                <div className="whitespace-pre-wrap break-words px-4 py-3 text-[14px] leading-7 text-foreground">
                  {pair.src}
                </div>
                <div className="whitespace-pre-wrap break-words border-t border-dashed border-border/60 bg-surface/35 px-4 py-3 text-[14px] leading-7 text-foreground/90 lg:border-l lg:border-t-0 lg:border-solid">
                  {pair.zh}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Expandable full-height original HTML view when images/tables exist */}
      {showOriginalHtml && html ? (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">原邮件 HTML 图文排版</p>
          <AutoHeightMailFrame html={html} title={`原邮件排版：${subject}`} />
        </div>
      ) : null}
    </div>
  );
}
