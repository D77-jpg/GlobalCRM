import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DataPagination } from '@/components/common/data-pagination';
import { GlobalSiteInquiries } from '@/components/customers/globalsite-inquiries';
import { useI18n } from '@/i18n';
import { apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useProjectStore } from '@/store/project.store';
import type { Paginated } from '@/types';

type ArchivedCustomer = { id: string; name: string; company?: string; archivedAt: string };

export function CustomerRecycleBin({ open, customerId, onOpenChange, onRestored }: {
  open: boolean;
  customerId?: string;
  onOpenChange: (open: boolean) => void;
  onRestored: () => void;
}) {
  const { t } = useI18n();
  const projectId = useProjectStore(state => state.activeProject?.id);
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [data, setData] = React.useState<Paginated<ArchivedCustomer>>();
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState<string>();
  const [error, setError] = React.useState('');
  const [refresh, setRefresh] = React.useState(0);
  const [review, setReview] = React.useState<string>();

  React.useEffect(() => {
    setPage(1);
    setReview(open ? customerId : undefined);
    setData(undefined);
  }, [open, customerId, projectId]);

  React.useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    setError('');
    void apiGet<Paginated<ArchivedCustomer>>('/customers/recycle-bin', { params: { id: customerId, page, limit } })
      .then(result => { if (live) setData(result); })
      .catch(reason => { if (live) setError(toErrorMessage(reason)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [customerId, limit, open, page, projectId, refresh]);

  async function restore(id: string) {
    setBusy(id);
    setError('');
    try {
      await apiPost(`/customers/recycle-bin/${id}/restore`, {});
      toast.success(t('customers.restored'));
      setReview(undefined);
      if (page > 1 && data?.items.length === 1) setPage(page - 1);
      else setRefresh(value => value + 1);
      onRestored();
    } catch (reason) {
      setError(toErrorMessage(reason));
    } finally {
      setBusy(undefined);
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-3xl">
      <DialogHeader>
        <DialogTitle>{t('customers.recycleBin')}</DialogTitle>
        <DialogDescription>{t('customers.recycleDescription')}</DialogDescription>
      </DialogHeader>
      <DialogBody className="max-h-[70vh] space-y-4 overflow-y-auto">
        {error && <div role="alert" className="flex items-center gap-2 text-sm text-destructive">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => setRefresh(value => value + 1)}>{t('customers.recycleRetry')}</Button>
        </div>}
        {loading ? <p role="status">{t('common.loading')}</p> : data?.items.length === 0 && <p>{t('customers.recycleEmpty')}</p>}
        {data?.items.map(row => <article key={row.id} className="space-y-3 rounded-md border p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 break-words">
              <h3 className="font-medium">{row.name}</h3>
              <p className="text-sm text-muted-foreground">{[row.company, formatDateTime(row.archivedAt)].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="min-h-11" aria-expanded={review === row.id}
                onClick={() => setReview(current => current === row.id ? undefined : row.id)}>{t('customers.recycleReview')}</Button>
              <Button type="button" className="min-h-11" disabled={Boolean(busy)} loading={busy === row.id}
                onClick={() => void restore(row.id)}>{t('customers.restore')}</Button>
            </div>
          </div>
          {review === row.id && <GlobalSiteInquiries customerId={row.id} archived />}
        </article>)}
        {!customerId && data && data.total > limit && <DataPagination page={page} totalPages={data.totalPages} total={data.total}
          limit={limit} onPageChange={setPage} onLimitChange={value => { setLimit(value); setPage(1); }} disabled={loading} />}
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
