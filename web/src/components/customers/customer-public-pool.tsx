import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { DataPagination } from '@/components/common/data-pagination';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAsync } from '@/hooks/use-async';
import { useI18n } from '@/i18n';
import { apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth.store';
import type { Paginated } from '@/types';

type PoolRow = { id: string; label: string; country?: string };

export function CustomerPublicPool({ reminders, onClose, onChanged }: {
  reminders: boolean; onClose: () => void; onChanged: () => void;
}) {
  const { t } = useI18n();
  const readOnly = useAuthStore(state => state.user?.role === 'viewer');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState('');
  const root = '/customers/public-pool';
  const rows = useAsync(() => apiGet<Paginated<PoolRow>>(root + (reminders ? '/reminders' : ''), { params: { page, limit } }), [reminders, page, limit]);
  async function execute(id: string) {
    setError('');
    setBusy(id);
    try {
      await apiPost(root + '/' + id + (reminders ? '/release' : '/claim'), {});
      toast.success(t(reminders ? 'sales.released' : 'sales.claimed'));
      if (page > 1 && rows.data?.items.length === 1) setPage(page - 1);
      else await rows.run();
      onChanged();
    } catch (reason) {
      setError(toErrorMessage(reason));
    } finally {
      setBusy(undefined);
    }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>{t(reminders ? 'sales.poolReminders' : 'sales.pool')}</DialogTitle>
        <DialogDescription>{t(reminders ? 'sales.poolReminderDescription' : 'sales.poolDescription')}</DialogDescription>
      </DialogHeader>
      <DialogBody className="max-h-[70vh] space-y-3 overflow-y-auto">
        {(error || rows.error) && <p role="alert" className="text-destructive">{error || rows.error}</p>}
        {rows.loading ? <p role="status">{t('common.loading')}</p> : rows.data?.items.length === 0 &&
          <p>{t(reminders ? 'sales.poolRemindersEmpty' : 'sales.poolEmpty')}</p>}
        {rows.data?.items.map(row => <article key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
          <div className="min-w-0 break-words text-sm">
            {reminders
              ? <Link to={'/customers/' + row.id} className="font-semibold text-primary underline underline-offset-2">{row.label}</Link>
              : <p className="font-semibold">{row.label}</p>}
            {row.country && <p className="text-muted-foreground">{row.country}</p>}
          </div>
          {!readOnly && <Button type="button" variant="outline" className="min-h-11" loading={busy === row.id} disabled={Boolean(busy)}
            onClick={() => void execute(row.id)}>{t(reminders ? 'sales.release' : 'sales.claim')}</Button>}
        </article>)}
        {rows.data && rows.data.total > limit && <DataPagination page={page} totalPages={rows.data.totalPages} total={rows.data.total}
          limit={limit} onPageChange={setPage} onLimitChange={value => { setLimit(value); setPage(1); }} disabled={rows.loading} />}
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
