import * as React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { useI18n } from '@/i18n';

type Evidence = { sourceId: string; title: string; page?: number; start: number; end: number; quote: string; reviewRequired: boolean };
type Preview = {
  source: { title: string; customerId: string | null };
  fingerprint: string;
  lines: { fields: Record<string, { value: string; evidence: Evidence[] }>; conflicts: string[] }[];
  rfqLines: { product: string; qty: string }[];
  history: { id: string; quotationNo: string; version: number; items: { product: string; qty: number }[] }[];
  translation?: string;
  warnings: string[];
};
type Job = { status: 'new' | 'pending' | 'running' | 'ready' | 'failed' | 'stale'; preview?: Preview; rfqId?: string };
type DealChoice = { id: string; title: string; stage: string | null };

export function InboundSpecifications({ kind, id }: { kind: 'mail' | 'channel'; id: string }) {
  const { language, t } = useI18n();
  const zh = language === 'zh';
  const [open, setOpen] = React.useState(false);
  const [job, setJob] = React.useState<Job>();
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState<'retry' | 'adopt' | null>(null);
  const [refreshCount, setRefreshCount] = React.useState(0);
  const [deals, setDeals] = React.useState<DealChoice[]>([]);
  const [dealId, setDealId] = React.useState('none');
  const route = `/inbox/specifications/${kind}/${id}`;

  React.useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let poll: ReturnType<typeof setTimeout> | undefined;
    const refresh = async (request: boolean) => {
      try {
        const cfg = { signal: controller.signal };
        const data = request ? await apiPost<Job>(route, {}, cfg) : await apiGet<Job>(route, cfg);
        if (controller.signal.aborted) return;
        setJob(data);
        if (data.status === 'pending' || data.status === 'running') poll = setTimeout(() => void refresh(false), 2000);
      } catch (reason) {
        if (!controller.signal.aborted) setError(toErrorMessage(reason, zh ? '读取规格失败' : 'Unable to load specifications'));
      }
    };
    setError('');
    setJob(undefined);
    void refresh(true);
    return () => { controller.abort(); clearTimeout(poll); };
  }, [open, route, zh, refreshCount]);

  const customerId = job?.preview?.source.customerId;
  React.useEffect(() => {
    setDeals([]);
    setDealId('none');
    if (!open || !customerId) return;
    const controller = new AbortController();
    void apiGet<{ items: DealChoice[] }>(`/accounts/${customerId}/deals?limit=50`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setDeals(result.items.filter(row => ['inquiry', 'quoting', 'negotiating'].includes(row.stage ?? ''))); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [open, customerId]);

  async function retry(preview: Preview) {
    setSaving('retry');
    setError('');
    try {
      await apiPost(route, { retryFingerprint: preview.fingerprint });
      setRefreshCount(count => count + 1);
    } catch (reason) {
      setError(toErrorMessage(reason, t('inbox.specRetryError')));
    } finally { setSaving(null); }
  }

  async function adopt(preview: Preview) {
    setSaving('adopt');
    setError('');
    try {
      const result = await apiPost<{ id: string }>(`${route}/adopt`, { fingerprint: preview.fingerprint, dealId: dealId === 'none' ? undefined : dealId });
      setJob(current => current && { ...current, rfqId: result.id });
    } catch (reason) {
      setError(toErrorMessage(reason, zh ? '采纳失败' : 'Unable to create RFQ'));
    } finally { setSaving(null); }
  }

  const preview = job?.preview;
  const loading = !error && (!job || job.status === 'pending' || job.status === 'running');
  const labels: Record<string, string> = zh
    ? { product: '产品', material: '材质', size: '尺寸', qty: '数量', logo: '标识', color: '颜色', print: '印刷', closure: '开合', insert: '内托', packaging: '包装' }
    : { product: 'Product', material: 'Material', size: 'Size', qty: 'Quantity', logo: 'Logo', color: 'Color', print: 'Printing', closure: 'Closure', insert: 'Insert', packaging: 'Packaging' };
  return <>
    <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>{zh ? '来信规格' : 'Inquiry specifications'}</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>{zh ? '核对来信规格' : 'Review inquiry specifications'}</DialogTitle></DialogHeader>
        <DialogBody className="max-h-[70vh] space-y-4 overflow-y-auto">
          {loading && <p role="status" className="text-sm text-muted-foreground">{zh ? '正在提取正文和附件，可关闭后继续处理邮件。' : 'Reading the message and attachments. You can close this and keep working.'}</p>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {job && ['failed', 'stale'].includes(job.status) && <p role="status" className="text-sm text-muted-foreground">{job.rfqId ? t('inbox.specAdoptedSourceChanged') : zh ? '提取未完成或原文已更新。重新打开可重试，也可手工核价。' : 'Extraction failed or the source changed. Reopen to retry, or prepare the RFQ manually.'}</p>}
          {preview && <>
            {preview.translation && <details><summary className="text-sm">{zh ? '中文参考译文' : 'Chinese translation'}</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm">{preview.translation}</p></details>}
            {preview.lines.length === 0 && <p className="text-sm text-muted-foreground">{zh ? '来信未提取到明确规格，请查看原文补录。' : 'No explicit specifications found. Check the original message.'}</p>}
            {preview.lines.map((line, index) => <section key={index} className="rounded-md border border-border p-3 text-sm">
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2">
                {Object.entries(line.fields).map(([field, item]) => <React.Fragment key={field}>
                  <dt className="font-medium">{labels[field] ?? field}</dt>
                  <dd className="min-w-0 break-words">{item.value}
                    <ul className="text-xs text-muted-foreground">
                      {item.evidence.map(source => <li key={`${source.sourceId}:${source.start}`}>{source.title}{source.page ? ` · ${zh ? '页' : 'page'} ${source.page}` : ''}{source.reviewRequired ? ` · ${zh ? '对照原图' : 'check original image'}` : ''}</li>)}
                    </ul>
                  </dd>
                </React.Fragment>)}
              </dl>
              {line.conflicts.length > 0 && <p className="mt-2 text-sm text-destructive">{zh ? '需核对冲突字段' : 'Conflicting fields to verify'} · {line.conflicts.map(field => labels[field] ?? field).join(' / ')}</p>}
            </section>)}
            {preview.history.length > 0 && <details><summary className="text-sm">{zh ? '本客户相同产品的历史成交依据' : 'Accepted quotes for this customer and product'}</summary>
              <ul className="mt-1 space-y-1 text-sm">{preview.history.map(row => <li key={row.id}>{row.quotationNo} · v{row.version} · {row.items.map(item => `${item.product} × ${item.qty}`).join(' / ')}</li>)}</ul>
            </details>}
            {preview.warnings.length > 0 && <ul className="list-disc space-y-1 pl-4 text-sm text-muted-foreground">{preview.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
            {!job?.rfqId && <Button type="button" variant="outline" loading={saving === 'retry'} disabled={saving !== null} onClick={() => void retry(preview)}>{t('inbox.specRetry')}</Button>}
            {!job?.rfqId && deals.length > 0 && <Select value={dealId} onValueChange={setDealId}>
              <SelectTrigger aria-label={zh ? '关联在谈商机' : 'Link an open deal'}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="none">{zh ? '暂不关联商机' : 'No linked deal'}</SelectItem>
                {deals.map(deal => <SelectItem key={deal.id} value={deal.id}>{deal.title}</SelectItem>)}
              </SelectContent>
            </Select>}
            {!job?.rfqId && <Button type="button" loading={saving === 'adopt'} disabled={saving !== null || !preview.source.customerId || !preview.rfqLines.length}
                onClick={() => void adopt(preview)}>{zh ? '采纳为 RFQ 草稿' : 'Create RFQ draft'}</Button>}
          </>}
          {job?.rfqId && <Button asChild><Link to="/quotations?view=rfq">{zh ? '查看核价工作台' : 'Open RFQ workbench'}</Link></Button>}
        </DialogBody>
      </DialogContent>
    </Dialog>
  </>;
}
