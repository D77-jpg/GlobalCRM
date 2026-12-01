import * as React from 'react';
import { AlertTriangle, BookMarked, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useI18n } from '@/i18n';
import { apiGet, apiPost, apiPut, toErrorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth.store';

type MemoryField = 'material' | 'packaging' | 'communication' | 'payment_preference' | 'target_price_band';
type MemorySourceKind = 'mail' | 'channel' | 'followup' | 'workbench';

interface ApprovedMemory {
  id: string;
  field: MemoryField;
  value: string;
  version: number;
  sourceId: string;
  sourceKind?: MemorySourceKind;
  active: boolean;
  revoked?: boolean;
}

interface AutomationState {
  enabled: boolean;
  version: number;
  available: boolean;
  effectiveEnabled: boolean;
  lastErrorCode: string | null;
}

interface MemoryJobSummary {
  id: string;
  customerId: string;
  source: { kind: MemorySourceKind; id: string };
  status: string;
  version: number;
  attempts: number;
  issues: string[];
  errorCode: string | null;
  candidateCount: number;
}

interface MemoryCandidate {
  field: MemoryField;
  value: string;
  sourceKind: MemorySourceKind;
  sourceId: string;
  expectedSourceFingerprint: string;
  expectedVersion: number;
  needsChoice: boolean;
}

interface MemoryJobDetail extends MemoryJobSummary {
  candidates: MemoryCandidate[];
}

export function CustomerMemoryReview({ customerId }: { customerId: string }): React.JSX.Element {
  const { t } = useI18n();
  const role = useAuthStore((s) => s.user?.role);
  const readOnly = role === 'viewer';

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [memories, setMemories] = React.useState<ApprovedMemory[]>([]);
  const [automation, setAutomation] = React.useState<AutomationState | null>(null);
  const [savingToggle, setSavingToggle] = React.useState(false);
  const [activeJob, setActiveJob] = React.useState<MemoryJobDetail | null>(null);
  const [retryableJob, setRetryableJob] = React.useState<MemoryJobSummary | null>(null);
  const [selectedByField, setSelectedByField] = React.useState<Record<string, number>>({});
  const [ignoredFields, setIgnoredFields] = React.useState<Record<string, boolean>>({});
  const [submittingField, setSubmittingField] = React.useState<string | null>(null);
  const [retryingJob, setRetryingJob] = React.useState(false);

  const load = React.useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const cfg = signal ? { signal } : undefined;
      const [memRows, autoState, jobPage] = await Promise.all([
        apiGet<ApprovedMemory[]>(`/agent/customer-memory/${customerId}`, cfg),
        apiGet<AutomationState>('/agent/customer-memory-automation', cfg).catch(() => null),
        apiGet<{ items: MemoryJobSummary[] }>('/agent/customer-memory-jobs', cfg).catch(() => ({ items: [] })),
      ]);
      if (signal?.aborted) return;

      const activeMemories = (Array.isArray(memRows) ? memRows : []).filter((m) => m.active && !m.revoked);
      setMemories(activeMemories);
      setAutomation(autoState);

      const customerJobs = (jobPage?.items || []).filter(
        (j) => j.customerId.toLowerCase() === customerId.toLowerCase(),
      );
      const readyJob = customerJobs.find((j) => j.status === 'ready' && j.candidateCount > 0);
      const failedJob = !readyJob
        ? customerJobs.find((j) => ['uncertain', 'blocked', 'failed', 'waiting_budget'].includes(j.status) && j.attempts < 3)
        : undefined;
      setRetryableJob(failedJob ?? null);

      if (readyJob) {
        const detail = await apiGet<MemoryJobDetail>(`/agent/customer-memory-jobs/${readyJob.id}`, cfg);
        if (signal?.aborted) return;
        setActiveJob(detail.status === 'ready' && detail.candidates.length > 0 ? detail : null);
        const defaults: Record<string, number> = {};
        detail.candidates.forEach((cand, index) => {
          if (defaults[cand.field] === undefined) defaults[cand.field] = index;
        });
        setSelectedByField(defaults);
      } else {
        setActiveJob(null);
      }
    } catch (reason) {
      if (!signal?.aborted) {
        setError(toErrorMessage(reason, t('memoryReview.loadFailed')));
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [customerId, t]);

  React.useEffect(() => {
    const controller = new AbortController();
    setIgnoredFields({});
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const toggleAutomation = async (nextEnabled: boolean) => {
    if (!automation || savingToggle || readOnly) return;
    setSavingToggle(true);
    try {
      const updated = await apiPut<AutomationState>('/agent/customer-memory-automation', {
        enabled: nextEnabled,
        expectedVersion: automation.version,
      });
      setAutomation(updated);
      toast.success(t('memoryReview.toggleSaved'));
    } catch (reason) {
      toast.error(toErrorMessage(reason, t('memoryReview.loadFailed')));
      void load();
    } finally {
      setSavingToggle(false);
    }
  };

  const submitFieldProposal = async (field: MemoryField) => {
    if (!activeJob || readOnly) return;
    const candidateIndex = selectedByField[field];
    if (typeof candidateIndex !== 'number') return;
    setSubmittingField(field);
    try {
      const res = await apiPost<{ replayed?: boolean }>(
        `/agent/customer-memory-jobs/${activeJob.id}/proposals`,
        { candidate: candidateIndex },
      );
      toast.success(res.replayed ? t('memoryReview.replayed') : t('memoryReview.submitted'));
      setIgnoredFields((prev) => ({ ...prev, [field]: true }));
      void load();
    } catch (reason) {
      toast.error(toErrorMessage(reason));
    } finally {
      setSubmittingField(null);
    }
  };

  const handleRetryJob = async () => {
    if (!retryableJob || retryingJob || readOnly) return;
    setRetryingJob(true);
    try {
      await apiPost(`/agent/customer-memory-jobs/${retryableJob.id}/retry`, {
        expectedVersion: retryableJob.version,
        ...(retryableJob.status === 'uncertain' ? { acknowledgeUncertain: true } : {}),
      });
      await load();
    } catch (reason) {
      toast.error(toErrorMessage(reason));
    } finally {
      setRetryingJob(false);
    }
  };

  const fieldLabel = (field: MemoryField) => t(`memoryReview.field.${field}`);
  const sourceLabel = (kind: MemorySourceKind) => t(`memoryReview.source.${kind}`);

  const groupedCandidates = React.useMemo(() => {
    if (!activeJob) return [];
    const groups = new Map<MemoryField, { index: number; candidate: MemoryCandidate }[]>();
    activeJob.candidates.forEach((candidate, index) => {
      if (ignoredFields[candidate.field]) return;
      const list = groups.get(candidate.field) ?? [];
      list.push({ index, candidate });
      groups.set(candidate.field, list);
    });
    return [...groups.entries()].map(([field, entries]) => {
      const existing = memories.find((m) => m.field === field);
      const isConflict = entries.length > 1 || entries.some((e) => e.candidate.needsChoice) || Boolean(existing);
      return { field, entries, existing, isConflict };
    });
  }, [activeJob, ignoredFields, memories]);

  return (
    <Card data-testid="customer-memory-review">
      <CardHeader className="pb-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-1.5 text-sm">
            <BookMarked className="h-4 w-4 text-primary" aria-hidden />
            {t('memoryReview.title')}
          </CardTitle>
          {groupedCandidates.length > 0 ? (
            <Badge variant="outline" className="border-amber-500/50 text-[10px] text-amber-700 dark:text-amber-300">
              {t('memoryReview.pendingBadge', { count: groupedCandidates.length })}
            </Badge>
          ) : null}
        </div>
        {automation ? (
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            {automation.available && !readOnly ? (
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={automation.enabled}
                  disabled={savingToggle}
                  onChange={(e) => void toggleAutomation(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border accent-primary"
                />
                <span>{t('memoryReview.autoLabel')}</span>
                {!automation.enabled ? <span className="opacity-75">({t('memoryReview.autoOffHint')})</span> : null}
              </label>
            ) : (
              <span>{automation.available ? t('memoryReview.autoLabel') : t('memoryReview.autoUnavailable')}</span>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-1.5 text-[11px]"
              disabled={loading}
              onClick={() => void load()}
              aria-label={t('memoryReview.retryLoad')}
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} aria-hidden />
            </Button>
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-3 text-xs">
        {loading ? (
          <p role="status" className="flex items-center gap-1.5 text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            {t('common.loading')}
          </p>
        ) : error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-destructive">
            <span>{error}</span>
            <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void load()}>
              {t('memoryReview.retryLoad')}
            </Button>
          </div>
        ) : (
          <>
            {/* Approved long-term buyer preferences */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-muted-foreground">{t('memoryReview.approvedTitle')}</p>
              {memories.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">{t('memoryReview.approvedEmpty')}</p>
              ) : (
                <dl className="space-y-1.5">
                  {memories.map((mem) => (
                    <div key={mem.id} className="rounded-md border border-border bg-muted/30 px-2.5 py-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="font-medium text-foreground">{fieldLabel(mem.field)}</dt>
                        <span className="font-mono text-[10px] text-muted-foreground">v{mem.version}</span>
                      </div>
                      <dd className="mt-0.5 break-words text-muted-foreground">{mem.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>

            {/* Conflict & candidate review cards (Option A) */}
            {groupedCandidates.map(({ field, entries, existing, isConflict }) => (
              <div
                key={field}
                data-testid={`memory-review-group-${field}`}
                className={`rounded-lg border p-2.5 space-y-2 ${
                  isConflict
                    ? 'border-amber-500/60 bg-amber-500/5'
                    : 'border-border bg-muted/25'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className={`font-semibold ${isConflict ? 'text-amber-800 dark:text-amber-300' : 'text-foreground'}`}>
                    {isConflict
                      ? t('memoryReview.conflictTitle', { field: fieldLabel(field) })
                      : t('memoryReview.reviewFieldTitle', { field: fieldLabel(field) })}
                  </span>
                  <span className="text-[10px] text-muted-foreground">{t('memoryReview.noAutoOverwrite')}</span>
                </div>

                {existing ? (
                  <p className="rounded bg-card px-2 py-1 text-[11px] text-muted-foreground border border-border">
                    {t('memoryReview.currentValue', { version: existing.version, value: existing.value })}
                  </p>
                ) : null}

                <div className="space-y-1.5" role="radiogroup" aria-label={fieldLabel(field)}>
                  {entries.map(({ index, candidate }) => (
                    <label
                      key={`${candidate.sourceKind}:${candidate.sourceId}:${index}`}
                      className="flex cursor-pointer items-start gap-2 rounded-md border border-border bg-card p-2 hover:border-primary/50"
                    >
                      <input
                        type="radio"
                        name={`mem-review-${field}`}
                        checked={selectedByField[field] === index}
                        onChange={() => setSelectedByField((prev) => ({ ...prev, [field]: index }))}
                        className="mt-0.5 accent-primary"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="font-medium text-foreground">{sourceLabel(candidate.sourceKind)}</div>
                        <div className="break-words text-muted-foreground">“{candidate.value}”</div>
                      </div>
                    </label>
                  ))}
                </div>

                {!readOnly ? (
                  <div className="flex justify-end gap-2 pt-0.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-[11px]"
                      onClick={() => setIgnoredFields((prev) => ({ ...prev, [field]: true }))}
                    >
                      {t('memoryReview.ignore')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 px-2.5 text-[11px]"
                      loading={submittingField === field}
                      disabled={submittingField !== null}
                      onClick={() => void submitFieldProposal(field)}
                    >
                      {t('memoryReview.submitApproval')}
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}

            {/* Retryable incomplete job */}
            {retryableJob && !readOnly ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {t('memoryReview.jobFailedHint', { status: retryableJob.status })}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px]"
                  loading={retryingJob}
                  onClick={() => void handleRetryJob()}
                >
                  {t('memoryReview.retryJob')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
