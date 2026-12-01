import * as React from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { apiGet } from '@/lib/api';
import { formatDate, getFollowUpState } from '@/lib/format';
import { useI18n } from '@/i18n';
import { useProjectStore } from '@/store/project.store';
import type { Customer, RfqDto } from '@/types';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'loaded'; rfqs: RfqDto[] };

const RFQ_STATUS_KEYS = new Set([
  'draft',
  'missing_info',
  'ready_for_costing',
  'costing_done',
  'quoted',
]);

export function CustomerActionHint({
  customer,
  onOpenRfq,
}: {
  customer: Customer;
  onOpenRfq: (rfqId?: string) => void;
}): React.JSX.Element {
  const { t } = useI18n();
  const projectId = useProjectStore((s) => s.activeProject?.id);
  const [state, setState] = React.useState<LoadState>({ kind: 'loading' });
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    void apiGet<RfqDto[]>('/workbench/rfqs', {
      params: { customerId: customer.id },
      signal: controller.signal,
    })
      .then((items) => {
        if (!controller.signal.aborted) {
          setState({ kind: 'loaded', rfqs: Array.isArray(items) ? items : [] });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ kind: 'failed' });
        }
      });
    return () => controller.abort();
  }, [customer.id, projectId, reloadKey]);

  const overdue = getFollowUpState(customer.nextFollowUpAt) === 'overdue';
  const latestRfq = state.kind === 'loaded' ? state.rfqs[0] : undefined;
  const rfqStatusLabel = latestRfq && RFQ_STATUS_KEYS.has(latestRfq.status)
    ? t(`rfq.status.${latestRfq.status}` as Parameters<typeof t>[0])
    : latestRfq?.status ?? '';

  return (
    <div className="callout-sage space-y-2" data-testid="customer-action-hint">
      <div>
        <p className="font-semibold text-foreground">{t('customerHint.title')}</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{t('customerHint.source')}</p>
      </div>

      {state.kind === 'loading' ? (
        <p className="text-muted-foreground" role="status">
          {t('customerHint.loading')}
        </p>
      ) : state.kind === 'failed' ? (
        <div className="space-y-1.5">
          <p className="text-amber-800 dark:text-amber-300" role="status">
            {t('customerHint.failed')}
          </p>
          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-2 hover:text-primary"
          >
            <RefreshCw className="h-3 w-3" aria-hidden />
            {t('customerHint.retry')}
          </button>
        </div>
      ) : latestRfq ? (
        <div className="space-y-2">
          <div className="rounded-lg border border-border/80 bg-card/90 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-foreground">
                {t('customerHint.latestRfq')} · {latestRfq.rfqNo}
              </span>
              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                {rfqStatusLabel}
              </span>
            </div>
            {latestRfq.lines.slice(0, 3).map((line, index) => (
              <div key={`${latestRfq.id}-${index}`} className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="min-w-0 truncate text-muted-foreground">
                  {line.product?.trim() || t('customerHint.unnamedProduct')}
                </span>
                <span className="shrink-0 font-mono font-semibold text-foreground">
                  {line.qty?.trim() || t('customerHint.qtyPending')}
                </span>
              </div>
            ))}
            {latestRfq.lines.length > 3 ? (
              <p className="text-[11px] text-muted-foreground">
                {t('customerHint.moreLines', { count: latestRfq.lines.length - 3 })}
              </p>
            ) : null}
            {state.rfqs.length > 1 ? (
              <p className="text-[11px] text-muted-foreground">
                {t('customerHint.moreRfqs', { count: state.rfqs.length })}
              </p>
            ) : null}
          </div>

          <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
            {!customer.email ? (
              <li>{t('customerHint.noEmail')}</li>
            ) : customer.letterCount === 0 ? (
              <li>{t('customerHint.noLetter')}</li>
            ) : (
              <li>{t('customerHint.hasLetters', { count: customer.letterCount })}</li>
            )}
            {overdue ? (
              <li className="text-rose">
                {t('customerHint.overdue', { date: formatDate(customer.nextFollowUpAt) })}
              </li>
            ) : null}
            <li>{t('customerHint.checkRfqNext')}</li>
          </ul>

          <button
            type="button"
            onClick={() => onOpenRfq(latestRfq.id)}
            className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-2 hover:text-primary"
          >
            {t('customerHint.openLatestRfq')}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
            {!customer.email ? (
              <li>{t('customerHint.noEmail')}</li>
            ) : customer.letterCount === 0 ? (
              <li>{t('customerHint.noLetter')}</li>
            ) : (
              <li>{t('customerHint.hasLetters', { count: customer.letterCount })}</li>
            )}
            {overdue ? (
              <li className="text-rose">
                {t('customerHint.overdue', { date: formatDate(customer.nextFollowUpAt) })}
              </li>
            ) : null}
            {!customer.interestedProducts && !customer.expectedQuantity ? (
              <li>{t('customerHint.emptyRfq')}</li>
            ) : null}
          </ul>
          <button
            type="button"
            onClick={() => onOpenRfq(undefined)}
            className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-2 hover:text-primary"
          >
            {t('customerHint.openRfq')}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
