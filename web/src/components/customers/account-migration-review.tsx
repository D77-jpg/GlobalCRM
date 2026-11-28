import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DataPagination } from '@/components/common/data-pagination';
import { useAsync } from '@/hooks/use-async';
import { useI18n } from '@/i18n';
import { apiGet, apiPut, toErrorMessage } from '@/lib/api';
import type { Paginated } from '@/types';

type Review = { accountId: string; name: string; reasons: ('shared_domain' | 'unclear_owner' | 'unclear_quotation')[] };

export function AccountMigrationReview({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState('');
  const reviews = useAsync(() => apiGet<Paginated<Review>>('/accounts/migration-reviews', { params: { page, limit } }), [page, limit]);
  async function markReviewed(id: string) {
    setBusy(id);
    setError('');
    try {
      await apiPut('/accounts/' + id + '/migration-review');
      if (page > 1 && reviews.data?.items.length === 1) setPage(page - 1);
      else await reviews.run();
    } catch (reason) {
      setError(toErrorMessage(reason));
    } finally {
      setBusy(undefined);
    }
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>{t('account.reviewTitle')}</DialogTitle>
        <DialogDescription>{t('account.reviewDescription')}</DialogDescription>
      </DialogHeader>
      <DialogBody className="max-h-[70vh] space-y-3 overflow-y-auto">
        {(error || reviews.error) && <p role="alert" className="text-destructive">{error || reviews.error}</p>}
        {reviews.loading ? <p role="status">{t('common.loading')}</p> : reviews.data?.items.length === 0 && <p>{t('account.reviewEmpty')}</p>}
        {reviews.data?.items.map(row => <article key={row.accountId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
          <div className="min-w-0 break-words text-sm">
            <Link className="font-semibold text-primary underline underline-offset-2" to={'/customers/' + row.accountId + '?deals=1'}>{row.name}</Link>
            <p className="text-muted-foreground">{row.reasons.map(reason => t(`account.${reason}`)).join(' · ')}</p>
          </div>
          <Button type="button" variant="outline" className="min-h-11" loading={busy === row.accountId} disabled={Boolean(busy)}
            onClick={() => void markReviewed(row.accountId)}>{t('account.reviewDone')}</Button>
        </article>)}
        {reviews.data && reviews.data.total > limit && <DataPagination page={page} totalPages={reviews.data.totalPages}
          total={reviews.data.total} limit={limit} onPageChange={setPage} onLimitChange={next => { setLimit(next); setPage(1); }} disabled={reviews.loading} />}
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
