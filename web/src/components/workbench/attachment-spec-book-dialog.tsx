import * as React from 'react';
import { BookOpen, Download, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface MailSpecBookDto {
  id: string;
  mailId: string;
  attachmentIds: string[];
  attachmentNames: string[];
  eyebrow: string;
  titleZh: string;
  titleEn: string;
  subtitle: string;
  pageCount: number;
  updatedAt: string;
  html?: string;
}

function downloadHtmlString(html: string, filename: string) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function MailAttachmentSpecAction({
  mailId,
  attachments,
}: {
  mailId: string;
  attachments: { id: string; name: string; size: number; blocked?: string }[];
}): React.JSX.Element | null {
  const readable = React.useMemo(
    () =>
      attachments.filter((a) => {
        if (a.blocked) return false;
        const ext = a.name.split('.').pop()?.toLowerCase() ?? '';
        return ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'docx', 'xlsx', 'txt', 'csv'].includes(ext);
      }),
    [attachments],
  );

  const [existing, setExisting] = React.useState<MailSpecBookDto | null>(null);
  const [activeDoc, setActiveDoc] = React.useState<MailSpecBookDto | null>(null);
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (readable.length === 0) return;
    let active = true;
    void apiGet<MailSpecBookDto[]>(`/mail/${mailId}/spec-books`)
      .then((list) => {
        if (active && list.length > 0) setExisting(list[0]);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [mailId, readable.length]);

  if (readable.length === 0) return null;

  const openOrGenerate = async (forceRegenerate = false) => {
    setOpen(true);
    if (!forceRegenerate && existing) {
      if (activeDoc?.id === existing.id && activeDoc.html) return;
      setLoading(true);
      try {
        const full = await apiGet<MailSpecBookDto>(`/mail/${mailId}/spec-books/${existing.id}`);
        setActiveDoc(full);
        return;
      } catch {
        // Fall through to generate
      } finally {
        setLoading(false);
      }
    }

    setLoading(true);
    try {
      const created = await apiPost<MailSpecBookDto>(`/mail/${mailId}/spec-books`, {
        attachmentIds: readable.map((r) => r.id),
        forceRegenerate,
      });
      setExisting(created);
      setActiveDoc(created);
      toast.success('已整理为中英对照规格书，可直接浏览或下载 HTML 发给供应商');
    } catch (e) {
      toast.error('整理附件规格书失败', { description: toErrorMessage(e) });
      setOpen(false);
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = () => {
    if (!activeDoc?.html) return;
    const safeName = `${(activeDoc.titleZh || '包装设计明细-中英对照').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80)}.html`;
    downloadHtmlString(activeDoc.html, safeName);
    toast.success(`已导出 ${safeName}`);
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/[0.04] px-3.5 py-2.5 text-xs">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-semibold text-foreground">
            <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden />
            {existing ? `已整理：${existing.titleZh}` : `附件中英对照规格书（共 ${readable.length} 个可整理附件）`}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            一键将 PDF/图片/文档整理为「左英右中对照 + 原页附图放大」单文件 HTML，方便自己核对或直接发给供应商
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            variant={existing ? 'default' : 'outline'}
            size="sm"
            className="h-8 gap-1.5 text-xs"
            disabled={loading}
            onClick={() => void openOrGenerate(false)}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {existing ? '查看中英对照规格书' : 'AI 整理中英对照规格书'}
          </Button>
        </div>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[90vh] max-w-[1360px] w-[95vw] flex-col overflow-hidden p-0">
          <DialogHeader className="flex shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/80 px-5 py-3 pr-12">
            <div className="min-w-0">
              <DialogTitle className="truncate text-sm font-semibold">
                {activeDoc?.titleZh || '正在整理附件中英对照规格书…'}
              </DialogTitle>
              {activeDoc ? (
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  来源附件：{activeDoc.attachmentNames.join('、')} · {activeDoc.pageCount} 页
                </p>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={loading}
                onClick={() => void openOrGenerate(true)}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                重新整理
              </Button>
              <Button
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={loading || !activeDoc?.html}
                onClick={handleDownload}
              >
                <Download className="h-3.5 w-3.5" />
                下载 HTML（发给供应商）
              </Button>
            </div>
          </DialogHeader>
          <DialogBody className="flex min-h-0 flex-1 flex-col overflow-hidden p-0">
            {loading && !activeDoc?.html ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="text-sm font-semibold text-foreground">正在解析附件页面、渲染原页图并生成中英对照规格书…</p>
                <p className="max-w-md text-xs text-muted-foreground">
                  大附件或图片 PDF 约需 10–30 秒，整理完成后会自动保存，下次打开直接秒开不重复消耗 AI。
                </p>
              </div>
            ) : activeDoc?.html ? (
              <iframe
                title={activeDoc.titleZh}
                sandbox="allow-scripts allow-modals"
                className="h-full w-full flex-1 border-0 bg-[#FBF9F6]"
                srcDoc={activeDoc.html}
              />
            ) : null}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}
