import * as React from 'react';
import { AlertTriangle, ExternalLink, History, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n';
import { useWorkspaceNavigate } from '@/hooks/use-workspace-navigate';
import { apiPost, toErrorMessage } from '@/lib/api';

interface SimilarDealMatch {
  quotationId: string;
  quotationNo: string;
  version: number;
  customerId: string;
  itemIndex: number;
  product: string;
  model?: string;
  colorSpec?: string;
  quantity: number;
  unitPrice: number;
  currency: string;
  requestLine: number;
  requestedProduct: string;
  relation: 'same_product' | 'variant' | 'alternative';
}

interface SimilarDealsResult {
  status: 'ready' | 'partial' | 'unavailable';
  sourceFingerprint: string;
  matches: SimilarDealMatch[];
  coverage: {
    matchingQuotations: number;
    examinedItems: number;
    limited: boolean;
  };
  issues: string[];
}

export interface InboundSimilarDealsProps {
  kind: 'mail' | 'channel';
  id: string;
  fingerprint: string;
}

export function InboundSimilarDeals({ kind, id, fingerprint }: InboundSimilarDealsProps): React.JSX.Element {
  const { t } = useI18n();
  const navigate = useWorkspaceNavigate();
  const [expanded, setExpanded] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [result, setResult] = React.useState<SimilarDealsResult | null>(null);
  const controllerRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    controllerRef.current?.abort();
    setResult(null);
    setError('');
    setLoading(false);
  }, [kind, id, fingerprint]);

  React.useEffect(() => () => controllerRef.current?.abort(), []);

  const fetchSimilar = React.useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setExpanded(true);
    setLoading(true);
    setError('');
    try {
      const data = await apiPost<SimilarDealsResult>(
        `/inbox/specifications/${kind}/${id}/similar-deals`,
        { fingerprint },
        { signal: controller.signal },
      );
      if (!controller.signal.aborted) setResult(data);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(toErrorMessage(reason, t('similarDeals.failed')));
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [kind, id, fingerprint, t]);

  const relationLabel = (relation: SimilarDealMatch['relation']) => t(`similarDeals.rel.${relation}`);

  return (
    <section
      data-testid="inbound-similar-deals"
      className="rounded-lg border border-border bg-muted/25 p-3 text-xs space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          aria-expanded={expanded}
          onClick={() => {
            if (!expanded && !result && !loading) {
              void fetchSimilar();
            } else {
              setExpanded((prev) => !prev);
            }
          }}
        >
          <History className="h-3.5 w-3.5 text-primary" aria-hidden />
          {t('similarDeals.title')}
        </button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 px-2.5 text-[11px]"
          disabled={loading}
          onClick={() => void fetchSimilar()}
        >
          {loading ? (
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="h-3 w-3" aria-hidden />
          )}
          {result ? t('similarDeals.reload') : t('similarDeals.load')}
        </Button>
      </div>

      <p className="text-[11px] text-muted-foreground">{t('similarDeals.disclaimer')}</p>

      {expanded && loading ? (
        <p role="status" className="flex items-center gap-1.5 text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          {t('similarDeals.loading')}
        </p>
      ) : null}

      {expanded && error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-2.5 py-2 text-destructive">
          <span>{error}</span>
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void fetchSimilar()}>
            {t('similarDeals.reload')}
          </Button>
        </div>
      ) : null}

      {expanded && !loading && !error && result ? (
        result.status === 'unavailable' ? (
          <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <p>{t('similarDeals.unavailable')}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {result.status === 'partial' || result.coverage.limited ? (
              <div
                data-testid="similar-deals-partial-banner"
                className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                <span>
                  {t('similarDeals.partialBanner', {
                    matching: result.coverage.matchingQuotations,
                    examined: result.coverage.examinedItems,
                  })}
                </span>
              </div>
            ) : (
              <p className="rounded-md border border-border bg-card px-2.5 py-1.5 text-[11px] text-muted-foreground">
                {t('similarDeals.readyBanner', {
                  matching: result.coverage.matchingQuotations,
                  examined: result.coverage.examinedItems,
                })}
              </p>
            )}

            {result.matches.length === 0 ? (
              <p className="text-muted-foreground">{t('similarDeals.empty')}</p>
            ) : (
              <ul className="space-y-1.5">
                {result.matches.map((match) => (
                  <li
                    key={`${match.quotationId}:${match.itemIndex}:${match.requestLine}`}
                    className="rounded-md border border-border bg-card p-2.5 space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-foreground">
                        {match.quotationNo} (v{match.version})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="secondary" className="text-[10px]">
                          {relationLabel(match.relation)}
                        </Badge>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 px-1.5 text-[11px] text-primary"
                          onClick={() => navigate(`/quotations?quotationId=${encodeURIComponent(match.quotationId)}`)}
                        >
                          {t('similarDeals.openQuotation')}
                          <ExternalLink className="h-3 w-3" aria-hidden />
                        </Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                      <span className="min-w-0 break-words">
                        {match.product}
                        {match.model ? ` · ${match.model}` : ''}
                        {match.colorSpec ? ` · ${match.colorSpec}` : ''}
                      </span>
                      <span className="shrink-0 font-mono font-semibold tabular-nums text-foreground">
                        {match.quantity.toLocaleString()} pcs · {match.currency} {match.unitPrice}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      ) : null}
    </section>
  );
}
