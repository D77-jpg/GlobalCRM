import * as React from 'react';
import { BookOpen, CheckCircle2, Copy, CornerDownLeft, Languages, RefreshCw, Sparkles, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { apiGet, apiPost, ApiClientError, toErrorMessage } from '@/lib/api';
import { cn, createClientId } from '@/lib/utils';
import { assertReplySource, editReplyDraft, finishReplyTransform, initialReplyDrafts, prepareReplyStrategies, replyWasEdited, type ReplyDrafts } from '@/lib/reply-strategy-drafts';
import { useI18n } from '@/i18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { useWorkspacePage } from '@/components/workspace/workspace-context';
import type { BusinessReplySet, ReplyStrategyKey } from '@/types/reply-strategies';
import type { GuardCheckItem } from '@/types';
import type { MailCopilotPaneProps } from './mail-copilot-pane';

const transport = {
  get: <T,>(path: string, signal: AbortSignal) => apiGet<T>(path, { signal }),
  post: <T,>(path: string, data: unknown, signal: AbortSignal) => apiPost<T>(path, data, { signal }),
};
const tones = ['professional', 'concise', 'friendly', 'formal'] as const;
type Busy = 'generate' | 'recover' | 'rewrite' | 'translate' | 'apply' | null;
function savedRequest(slot: string): string | null {
  try { const value = sessionStorage.getItem(slot); return value && /^[\w-]{8,128}$/.test(value) ? value : null; } catch { return null; }
}

export function MailReplyStrategies({ sourceMailId: mailId, customerId, subject = '', inboundText = '', threadText = '', contactName,
  onApplyReply, onLegacy, requestSlot, enabled }: MailCopilotPaneProps & {
    sourceMailId: string; customerId: string; requestSlot: string; enabled: boolean; onLegacy: () => void;
  }): React.JSX.Element {
  const { t } = useI18n();
  const workspace = useWorkspacePage();
  const focused = enabled && (!workspace || workspace.focused && workspace.visible);
  const [result, setResult] = React.useState<BusinessReplySet | null>(null);
  const [drafts, setDrafts] = React.useState<ReplyDrafts>({});
  const [selectedKey, setSelectedKey] = React.useState<ReplyStrategyKey>('A');
  const [requestKey, setRequestKey] = React.useState(() => savedRequest(requestSlot));
  const [needsRecovery, setNeedsRecovery] = React.useState(!!requestKey);
  const [busy, setBusy] = React.useState<Busy>(null);
  const [notice, setNotice] = React.useState('');
  const [checks, setChecks] = React.useState<GuardCheckItem[]>([]);
  const [confirm, setConfirm] = React.useState(false);
  const [showTranslation, setShowTranslation] = React.useState(false);
  const controller = React.useRef<AbortController | null>(null);
  const draftSetId = React.useRef<string | null>(null);
  const draftRef = React.useRef(drafts);
  draftRef.current = drafts;
  const selectedKeyRef = React.useRef(selectedKey);
  selectedKeyRef.current = selectedKey;
  const id = React.useId();
  const strategy = result?.strategies.find(row => row.key === selectedKey);
  const draft = drafts[selectedKey];
  const edited = !!strategy && replyWasEdited(strategy, draft);
  const hasEdits = !!result?.strategies.some(row => replyWasEdited(row, drafts[row.key]));
  const sourcePath = `/inbox/reply-strategies/mail/${encodeURIComponent(mailId)}`;
  const ready = result?.status === 'ready' && result.strategies.length === 3;

  React.useEffect(() => () => { controller.current?.abort(); controller.current = null; }, []);

  const receive = React.useCallback((next: BusinessReplySet) => {
    assertReplySource(next, mailId, customerId);
    if (next.status === 'ready' && draftSetId.current !== next.id) {
      draftSetId.current = next.id;
      setDrafts(initialReplyDrafts(next));
      setSelectedKey(next.selectedKey ?? 'A');
      setChecks([]);
    }
    setResult(next);
    setNeedsRecovery(next.status === 'generating' || next.status === 'uncertain');
    setNotice(next.status === 'ready' ? '' : t(next.status === 'unavailable' ? 'replyStrategies.unavailable'
      : next.status === 'failed' ? 'replyStrategies.failed' : 'replyStrategies.uncertain'));
  }, [mailId, customerId, t]);

  const recover = React.useCallback(async () => {
    if (controller.current || !requestKey) return;
    const pending = new AbortController(); controller.current = pending; setBusy('recover');
    try {
      const next = await apiGet<BusinessReplySet>(`${sourcePath}?requestKey=${encodeURIComponent(requestKey)}`, { signal: pending.signal });
      pending.signal.throwIfAborted(); receive(next);
    } catch (error) {
      if (!pending.signal.aborted) {
        setNotice(error instanceof ApiClientError && error.status === 409 ? t('replyStrategies.sourceChanged') : toErrorMessage(error, t('replyStrategies.uncertain')));
        // A source conflict is definitive. A missing or timed-out POST remains
        // unconfirmed: do not issue another model request automatically.
        setNeedsRecovery(!(error instanceof ApiClientError && error.status === 409));
      }
    } finally { if (!pending.signal.aborted) setBusy(null); if (controller.current === pending) controller.current = null; }
  }, [requestKey, sourcePath, receive, t]);

  // Restoring a tab only reads the stored request. It never starts generation.
  const restored = React.useRef(false);
  React.useEffect(() => {
    if (restored.current || !requestKey) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) { restored.current = true; void recover(); } });
    return () => { cancelled = true; };
  }, [requestKey, recover]);

  const generate = async () => {
    if (controller.current || needsRecovery) return;
    setConfirm(false);
    const pending = new AbortController(); controller.current = pending; setBusy('generate'); setNotice('');
    let posted = false;
    const nextKey = createClientId();
    try {
      const next = await prepareReplyStrategies({ mailId, customerId, requestKey: nextKey, signal: pending.signal, transport,
        beforeGenerate: () => {
          pending.signal.throwIfAborted(); posted = true;
          setRequestKey(nextKey); setNeedsRecovery(true);
          try { sessionStorage.setItem(requestSlot, nextKey); } catch { /* Recovery remains available in this mounted tab. */ }
        } });
      pending.signal.throwIfAborted();
      if (next) receive(next); else setNotice(t('replyStrategies.waiting'));
    } catch (error) {
      if (!pending.signal.aborted) {
        setNotice(toErrorMessage(error, t(posted ? 'replyStrategies.uncertain' : 'replyStrategies.failed')));
        if (posted) {
          const rejected = error instanceof ApiClientError && [400, 401, 403, 404, 413, 422, 429].includes(error.status);
          setNeedsRecovery(!rejected);
          if (rejected) { setRequestKey(null); try { sessionStorage.removeItem(requestSlot); } catch { /* No sensitive state is stored. */ } }
        }
      }
    } finally { if (!pending.signal.aborted) setBusy(null); if (controller.current === pending) controller.current = null; }
  };

  const changeTab = React.useCallback((key: string) => { setSelectedKey(key as ReplyStrategyKey); setShowTranslation(false); setChecks([]); }, []);
  React.useEffect(() => {
    if (!focused || !ready || busy === 'apply') return;
    const onKey = (event: KeyboardEvent) => {
      const index = ['1', '2', '3'].indexOf(event.key);
      if (event.altKey && !event.ctrlKey && !event.metaKey && index >= 0) { event.preventDefault(); changeTab(['A', 'B', 'C'][index]); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [focused, ready, busy, changeTab]);

  const edit = (patch: { subject?: string; body?: string }) => {
    setDrafts(old => editReplyDraft(old, selectedKey, patch)); setChecks([]); setShowTranslation(false);
  };
  const transform = async (kind: 'translate' | 'rewrite', tone?: typeof tones[number]) => {
    if (!draft?.body.trim() || controller.current) return;
    const key = selectedKey, revision = draft.revision;
    const pending = new AbortController(); controller.current = pending; setBusy(kind);
    try {
      const response = kind === 'translate'
        ? await apiPost<{ body: string }>('/agent/translate', { subject: draft.subject, body: draft.body }, { signal: pending.signal })
        : await apiPost<{ body: string; zh: string }>('/workbench/rewrite', {
          subject: draft.subject, body: draft.body, tone, customerId, inboundText: inboundText.slice(0, 30000),
        }, { signal: pending.signal });
      pending.signal.throwIfAborted();
      const patch = kind === 'translate' ? { zh: response.body } : { body: response.body, zh: 'zh' in response && typeof response.zh === 'string' ? response.zh : '' };
      setDrafts(old => finishReplyTransform(old, key, revision, patch));
      if (kind === 'translate' && selectedKeyRef.current === key && draftRef.current[key]?.revision === revision) setShowTranslation(true);
      setChecks([]);
    } catch (error) { if (!pending.signal.aborted) toast.error(toErrorMessage(error, t('replyStrategies.failed'))); }
    finally { if (!pending.signal.aborted) setBusy(null); if (controller.current === pending) controller.current = null; }
  };

  const apply = async () => {
    if (!onApplyReply || !result || !draft?.body.trim() || controller.current || needsRecovery) return;
    const key = selectedKey, revision = draft.revision;
    const pending = new AbortController(); controller.current = pending; setBusy('apply'); setChecks([]);
    try {
      // Keep the original pre-review safety gate for human edits and rewrites.
      const review = await apiPost<{ checks: GuardCheckItem[] }>('/workbench/guardrails/check', {
        customerId, subject: draft.subject, body: draft.body, scenario: 'auto', channel: 'email',
        inboundText: inboundText.slice(0, 30000), threadText: threadText.slice(-30000), contactName,
        threadSubject: subject.slice(0, 450),
      }, { signal: pending.signal });
      pending.signal.throwIfAborted(); setChecks(review.checks);
      if (review.checks.some(row => row.severity === 'bad')) return;
      const next = await apiPost<BusinessReplySet>(`${sourcePath}/${encodeURIComponent(result.id)}/select`,
        { key, expectedVersion: result.version }, { signal: pending.signal });
      pending.signal.throwIfAborted(); assertReplySource(next, mailId, customerId);
      if (next.status !== 'ready' || next.selectedKey !== key || draftRef.current[key]?.revision !== revision) return;
      setResult(next); onApplyReply({ subject: draft.subject, content: draft.body, zh: draft.zh || undefined });
    } catch (error) {
      if (!pending.signal.aborted) setNotice(error instanceof ApiClientError && error.status === 409 ? t('replyStrategies.sourceChanged') : toErrorMessage(error, t('replyStrategies.failed')));
    } finally { if (!pending.signal.aborted) setBusy(null); if (controller.current === pending) controller.current = null; }
  };

  return <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-card" aria-label={t('replyStrategies.title')}>
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-primary" aria-hidden />{t('replyStrategies.title')}</h3>
      <Button size="sm" variant="outline" className="h-8 text-xs" loading={busy === 'generate' || busy === 'recover'} disabled={!!busy}
        onClick={() => needsRecovery ? void recover() : hasEdits ? setConfirm(true) : void generate()}>
        <RefreshCw className="h-3.5 w-3.5" aria-hidden />{t(needsRecovery ? 'replyStrategies.check' : result ? 'replyStrategies.regenerate' : 'replyStrategies.generate')}
      </Button>
    </div>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold">{t('replyStrategies.choose')}</span>
        <Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground" disabled={busy === 'apply'} onClick={onLegacy}>{t('replyStrategies.more')}</Button>
      </div>
      {notice || busy === 'generate' || !result ? <p className="rounded-lg border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground" role="status">
        {busy === 'generate' ? t('replyStrategies.generating') : notice || t('replyStrategies.empty')}
      </p> : null}
      {ready ? <Tabs value={selectedKey} onValueChange={changeTab} className="min-w-0">
        <TabsList className="grid h-auto min-h-14 w-full grid-cols-3 gap-1 overflow-visible rounded-lg border bg-muted/30 p-1" aria-label={t('replyStrategies.tabs')}>
          {result.strategies.map(row => <TabsTrigger key={row.key} value={row.key} disabled={busy === 'apply'}
            className="min-w-0 flex-col gap-1 whitespace-normal rounded-md border p-2 text-center text-xs leading-snug data-[state=active]:border-primary/40 data-[state=active]:bg-card data-[state=active]:shadow-sm">
            <span className="text-[10px] text-muted-foreground">{row.key}</span><span className="break-words">{row.title}</span>
          </TabsTrigger>)}
        </TabsList>
        {result.strategies.map(row => <TabsContent key={row.key} value={row.key} className="mt-3 space-y-4">
          <div className="space-y-1.5 text-xs leading-relaxed"><p className="font-medium">{row.objective}</p><p className="text-muted-foreground">{row.tradeOff}</p></div>
          <div className="flex flex-wrap items-center gap-1.5"><span className="mr-1 text-xs text-muted-foreground">{t('replyStrategies.tone')}</span>
            {tones.map(tone => <Button key={tone} size="sm" variant="outline" className="h-8 px-2.5 text-xs" disabled={!!busy || !draft?.body.trim()} onClick={() => void transform('rewrite', tone)}>{t(`replyStrategies.${tone}`)}</Button>)}
          </div>
          <div className="space-y-3 rounded-lg border p-3">
            <div className="space-y-1.5"><label className="text-xs text-muted-foreground" htmlFor={`${id}-${row.key}-subject`}>{t('replyStrategies.subject')}</label>
              <Input id={`${id}-${row.key}-subject`} value={drafts[row.key]?.subject ?? ''} maxLength={300} disabled={busy === 'apply' || busy === 'generate' || busy === 'recover'} onChange={event => edit({ subject: event.target.value })} className="h-9 text-xs" />
            </div>
            <div className="space-y-1.5"><div className="flex items-center justify-between gap-2 text-xs"><label htmlFor={`${id}-${row.key}-body`}>{t('replyStrategies.body')}</label><span className="text-muted-foreground">{t(edited ? 'replyStrategies.edited' : 'replyStrategies.pending')}</span></div>
              <Textarea id={`${id}-${row.key}-body`} value={drafts[row.key]?.body ?? ''} maxLength={8000} disabled={busy === 'apply' || busy === 'generate' || busy === 'recover'} onChange={event => edit({ body: event.target.value })} style={{ minHeight: '15rem' }} className="resize-y border-0 bg-transparent p-0 text-[13px] leading-7 shadow-none focus-visible:ring-1" />
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t pt-2">
              <Button size="sm" variant="ghost" className="h-8 px-1 text-xs" loading={busy === 'translate'} disabled={!!busy || !draft?.body.trim()} onClick={() => draft?.zh ? setShowTranslation(old => !old) : void transform('translate')}><Languages className="h-3.5 w-3.5" aria-hidden />{t('replyStrategies.translation')}</Button>
              <Button size="sm" variant="ghost" className="h-8 px-1 text-xs" disabled={!draft?.body} onClick={() => { void navigator.clipboard.writeText(draft?.body ?? '').then(() => toast.success(t('replyStrategies.copied'))).catch(() => toast.error(t('replyStrategies.copyFailed'))); }}><Copy className="h-3.5 w-3.5" aria-hidden />{t('replyStrategies.copy')}</Button>
              <span className="ml-auto text-[11px] text-muted-foreground">{t('replyStrategies.words', { count: draft?.body.trim().split(/\s+/).filter(Boolean).length ?? 0 })}</span>
            </div>
            {showTranslation && draft?.zh ? <p className="whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-xs leading-relaxed">{draft.zh}</p> : null}
          </div>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{t(edited ? 'replyStrategies.editedHint' : 'replyStrategies.reviewHint')}</p>
          {checks.filter(check => check.severity !== 'ok').map((check, index) => <p key={`${check.code}-${index}`} className={cn('flex items-start gap-2 rounded-md border p-2 text-xs', check.severity === 'bad' && 'text-destructive')} role="alert"><AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />{check.message}</p>)}
          <details className="rounded-lg border text-xs"><summary className="flex min-h-11 cursor-pointer items-center gap-2 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><BookOpen className="h-3.5 w-3.5" aria-hidden />{t('replyStrategies.basis')}<span className="ml-auto text-muted-foreground">{t('replyStrategies.basisCount', { count: row.sourceIds.length })}</span></summary>
            <div className="space-y-3 border-t p-3 leading-relaxed"><p>{row.rationale}</p><p><b>{t('replyStrategies.nextStep')}：</b>{row.nextStep}</p>
              {row.checks.map(check => <div key={check.id} className="space-y-1 rounded-md bg-muted/40 p-2"><p>{check.text}</p>{check.quotes?.map((quote, index) => <blockquote key={`${quote.sourceId}-${index}`} className="whitespace-pre-wrap border-l-2 pl-2 text-muted-foreground">{quote.quote}</blockquote>)}{check.reason ? <p className="text-muted-foreground">{check.reason}</p> : null}</div>)}
            </div>
          </details>
        </TabsContent>)}
      </Tabs> : null}
    </div>
    <div className="space-y-2 border-t bg-card px-4 py-3"><p className="text-[11px] text-muted-foreground">{t('replyStrategies.applyHint')}</p>
      <Button className="w-full" size="sm" loading={busy === 'apply'} disabled={!ready || !draft?.body.trim() || !!busy || needsRecovery || !onApplyReply} onClick={() => void apply()}><CornerDownLeft className="h-4 w-4" aria-hidden />{t('replyStrategies.apply')}</Button>
    </div>
    <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={t('replyStrategies.regenerateTitle')} description={t('replyStrategies.regenerateDescription')} confirmText={t('replyStrategies.continue')} cancelText={t('common.cancel')} onConfirm={generate} />
  </div>;
}
