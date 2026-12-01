import * as React from 'react';
import { BookOpen, ChevronRight, Mail, ReceiptText, RefreshCw, Settings2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { apiGet, apiPost, apiPut, ApiClientError, toErrorMessage } from '@/lib/api';
import { briefingCardCount, briefingDay, briefingDestination, unreadBriefing } from '@/lib/deal-briefing';
import { useI18n } from '@/i18n';
import { useCompanionState } from './companion-state';
import { useUiStore } from '@/store/ui.store';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { DealBriefingCard, DealBriefingFeed, DealBriefingSchedule } from '@/types/deal-briefing';

type FrameProps = React.PropsWithChildren<{ expanded: boolean; wide?: boolean; limitHeight?: number; title: string; onClose: () => void }>;
const weekdays = [0, 1, 2, 3, 4, 5, 6] as const;
function zones(current?: string | null) {
  let all: string[] = [];
  try { all = Intl.supportedValuesOf('timeZone'); } catch { /* The common IANA zones remain selectable. */ }
  return [...new Set([...(current ? [current] : []), 'Asia/Shanghai', 'UTC', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', ...all])];
}

/** Scoped by the parent key. Business data never enters the companion store. */
export function CompanionBriefing({ Frame, allowBadge, point, writable, returnFocus, projectId }: {
  Frame: React.ComponentType<FrameProps>; allowBadge: boolean; point: { x: number; y: number }; writable: boolean; returnFocus: () => void; projectId: string;
}) {
  const { t, language } = useI18n(), navigate = useNavigate();
  const view = useCompanionState(s => s.briefingView), show = useCompanionState(s => s.showBriefing);
  const chatOpen = useUiStore(s => s.agentOpen);
  const [schedule, setSchedule] = React.useState<DealBriefingSchedule | null>(null);
  const [feed, setFeed] = React.useState<DealBriefingFeed | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState<'load' | 'read' | 'save' | null>(null);
  const active = React.useRef<AbortController | null>(null), viewRef = React.useRef(view);
  const closeButton = React.useRef<HTMLButtonElement>(null);
  viewRef.current = view;
  const unread = unreadBriefing(feed, !!schedule?.enabled);
  const item = unread ?? feed?.items[0];
  const close = React.useCallback(() => { show('closed'); returnFocus(); }, [show, returnFocus]);

  const load = React.useCallback(async (force = false) => {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller; setBusy('load');
    try {
      const current = await apiGet<DealBriefingSchedule>('/deal-briefings/schedule', { signal: controller.signal, headers: { 'X-Project-Id': projectId } });
      controller.signal.throwIfAborted(); setSchedule(current);
      if (current.available && (current.enabled || force)) {
        const next = await apiGet<DealBriefingFeed>('/deal-briefings', { signal: controller.signal, headers: { 'X-Project-Id': projectId } });
        controller.signal.throwIfAborted(); setFeed(next);
      } else setFeed(null);
      setError('');
    } catch (e) {
      if (!controller.signal.aborted) { setFeed(null); setSchedule(null); setError(toErrorMessage(e, t('briefing.failed'))); }
    } finally { if (!controller.signal.aborted) setBusy(null); if (active.current === controller) active.current = null; }
  }, [t, projectId]);

  React.useEffect(() => () => { active.current?.abort(); active.current = null; show('closed'); }, [show]);
  React.useEffect(() => {
    if (viewRef.current !== 'settings') void load();
    const refresh = () => { if (!document.hidden && viewRef.current !== 'settings') void load(viewRef.current === 'feed'); };
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [load]);
  React.useEffect(() => { if (view === 'feed') void load(true); }, [view, load]);
  React.useEffect(() => { if (chatOpen && view === 'feed') show('closed'); }, [chatOpen, view, show]);
  React.useEffect(() => {
    if (view !== 'feed' || chatOpen) return;
    const request = requestAnimationFrame(() => closeButton.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(request);
  }, [view, chatOpen]);

  const markRead = async () => {
    if (!item || !writable || active.current) return;
    const id = item.id, controller = new AbortController(); active.current = controller; setBusy('read');
    try {
      const result = await apiPost<{ id: string; readAt: string }>(`/deal-briefings/${encodeURIComponent(id)}/read`, {}, { signal: controller.signal, headers: { 'X-Project-Id': projectId } });
      controller.signal.throwIfAborted();
      if (result.id !== id) throw new Error(t('briefing.readFailed'));
      setFeed(old => old && ({ ...old, items: old.items.map(row => row.id === id ? { ...row, readAt: result.readAt } : row) }));
      close();
    } catch (e) { if (!controller.signal.aborted) setError(toErrorMessage(e, t('briefing.readFailed'))); }
    finally { if (!controller.signal.aborted) setBusy(null); if (active.current === controller) active.current = null; }
  };
  const save = async (body: { enabled: boolean; expectedVersion: number; localTime?: string; timeZone?: string; weekdays?: number[] }) => {
    // A user action takes priority over a read-only background refresh.
    active.current?.abort(); active.current = null;
    const controller = new AbortController(); active.current = controller; setBusy('save');
    try {
      const next = await apiPut<DealBriefingSchedule>('/deal-briefings/schedule', body, { signal: controller.signal, headers: { 'X-Project-Id': projectId } });
      controller.signal.throwIfAborted(); setSchedule(next); if (!next.enabled) setFeed(null);
      setError(''); show('feed'); toast.success(t('briefing.saved'));
    } finally { if (!controller.signal.aborted) setBusy(null); if (active.current === controller) active.current = null; }
  };
  const openCard = async (card: DealBriefingCard) => {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller; setBusy('load');
    try {
      // Re-read before navigation so a card revoked since the popup opened
      // cannot masquerade as current business authority.
      const current = await apiGet<DealBriefingFeed>('/deal-briefings', { signal: controller.signal, headers: { 'X-Project-Id': projectId } });
      controller.signal.throwIfAborted(); setFeed(current);
      const present = current.items.flatMap(row => [...row.intent, ...row.silence]).find(row => row.kind === card.kind && row.dealId === card.dealId && row.suggestionKey === card.suggestionKey);
      const path = present && briefingDestination(present);
      if (path) { show('closed'); navigate(path); } else setError(t('briefing.failed'));
    } catch (e) { if (!controller.signal.aborted) { setFeed(null); setError(toErrorMessage(e, t('briefing.failed'))); } }
    finally { if (!controller.signal.aborted) setBusy(null); if (active.current === controller) active.current = null; }
  };
  const preparedAt = (() => {
    if (!item) return '';
    try { return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en', { timeZone: item.timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.generatedAt)); }
    catch { return item.localDay; }
  })();
  const title = item && item.localDay === briefingDay(item.timeZone) ? t('briefing.today') : t('briefing.title');
  const cards = item ? [...item.intent, ...item.silence] : [];
  const reasonKey = { email: 'briefing.email', whatsapp: 'briefing.whatsapp', inquiry: 'briefing.inquiry', customs: 'briefing.customs', quoting: 'briefing.quoting', negotiating: 'briefing.negotiating' } as const;

  return <>
    {allowBadge && view === 'closed' && unread ? <button type="button" className="companion-briefing-badge" style={point.y < 84 ? { top: 112, bottom: 'auto' } : undefined}
      aria-label={t('briefing.badgeLabel', { count: briefingCardCount(unread) })} aria-haspopup="dialog" onClick={() => show('feed')}>
      {t('briefing.badge', { count: briefingCardCount(unread) })}
    </button> : null}
    {view === 'feed' && !chatOpen ? <Frame expanded={false} limitHeight={480} title={title} onClose={close}>
      <div className="flex items-center justify-between gap-3 border-b px-4 py-4"><h2 className="text-sm font-semibold">{title}</h2><Button ref={closeButton} size="icon" variant="ghost" className="h-8 w-8" aria-label={t('briefing.close')} onClick={close}><X className="h-4 w-4" aria-hidden /></Button></div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {error ? <div className="space-y-2 text-xs" role="alert"><p>{error}</p><Button size="sm" variant="outline" disabled={!!busy} onClick={() => void load(true)}><RefreshCw className="h-3 w-3" aria-hidden />{t('briefing.retry')}</Button></div> : null}
        {item ? <><p className="flex flex-wrap justify-between gap-2 text-[11px] text-muted-foreground"><span>{preparedAt}</span><span>{t('briefing.private')}</span></p>
          <p className="text-xs leading-relaxed text-muted-foreground">{t('briefing.intro')}</p><div className="flex gap-4 border-b pb-3 text-xs"><span>{t('briefing.intent')} <b>{item.intent.length}</b></span><span>{t('briefing.silence')} <b>{item.silence.length}</b></span></div>
          {cards.map(card => <button key={`${card.kind}-${card.dealId}`} type="button" disabled={!!busy || !briefingDestination(card)} onClick={() => void openCard(card)} className="flex min-h-20 w-full items-center gap-3 rounded-md border-b px-1 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border bg-muted/40 text-xs font-semibold">{card.buyer.slice(0, 2).toUpperCase()}</span><span className="min-w-0 flex-1 space-y-1"><b className="block break-words text-xs">{card.buyer}</b><span className="block text-[11px] leading-relaxed text-muted-foreground">{card.quote ? t('briefing.quoteQuiet', { number: card.quote.number, days: card.quote.quietDays }) : card.reasons.filter(row => row.type in reasonKey).map(row => t(reasonKey[row.type as keyof typeof reasonKey])).join(' · ')}</span><span className="flex items-center gap-1 text-[10px] text-muted-foreground">{card.quote ? <><ReceiptText className="h-3 w-3" aria-hidden />USD {card.quote.usd.toLocaleString(language === 'zh' ? 'zh-CN' : 'en', { maximumFractionDigits: 2 })}</> : <><Mail className="h-3 w-3" aria-hidden />{card.title}</>}</span></span><ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </button>)}
          {!cards.length ? <p className="py-3 text-xs leading-relaxed text-muted-foreground">{t('briefing.noSuggestions')}</p> : null}
          <details className="py-1 text-xs text-muted-foreground"><summary className="flex min-h-9 cursor-pointer items-center gap-2"><BookOpen className="h-3.5 w-3.5" aria-hidden />{t('briefing.why')}</summary><p className="mt-2 leading-relaxed">{t('briefing.evidence')}</p></details>
        </> : !error ? <p className="py-4 text-xs leading-relaxed text-muted-foreground" role="status">{busy === 'load' ? t('common.loading') : t(!schedule?.available ? 'briefing.unavailable' : schedule.enabled ? 'briefing.empty' : 'briefing.off')}</p> : null}
      </div>
      <div className="flex items-center justify-between gap-3 border-t px-4 py-3"><Button size="sm" variant="ghost" className="px-1 text-xs" disabled={busy === 'read' || busy === 'save' || !schedule?.available || !writable} title={!writable ? t('briefing.readonly') : undefined} onClick={() => { active.current?.abort(); active.current = null; setBusy(null); show('settings'); }}><Settings2 className="h-3.5 w-3.5" aria-hidden />{t('briefing.settings')}</Button><Button size="sm" className="text-xs" disabled={!!busy} loading={busy === 'read'} onClick={() => item && writable ? void markRead() : close()}>{t('briefing.read')}</Button></div>
    </Frame> : null}
    {view === 'settings' && schedule ? <BriefingSettings key={schedule.available ? 'available' : 'unavailable'} initial={schedule} busy={busy === 'save'} writable={writable} onCancel={() => show('feed')} onSave={save} onConflict={() => void load(true)} /> : null}
  </>;
}

function BriefingSettings({ initial, busy, writable, onCancel, onSave, onConflict }: { initial: DealBriefingSchedule; busy: boolean; writable: boolean; onCancel: () => void;
  onSave: (body: { enabled: boolean; expectedVersion: number; localTime?: string; timeZone?: string; weekdays?: number[] }) => Promise<void>; onConflict: () => void;
}) {
  const { t } = useI18n(), id = React.useId();
  const [enabled, setEnabled] = React.useState(initial.enabled), [time, setTime] = React.useState(initial.localTime ?? ''), [zone, setZone] = React.useState(initial.timeZone ?? ''), [selectedDays, setDays] = React.useState(initial.weekdays);
  const [error, setError] = React.useState(''), [conflict, setConflict] = React.useState(false);
  const version = React.useRef(initial.version), options = React.useMemo(() => zones(initial.timeZone), [initial.timeZone]);
  const submit = async () => {
    if (busy || conflict || !writable) return;
    if (enabled && (!time || !zone || !selectedDays.length)) { setError(t('briefing.required')); return; }
    try { await onSave(enabled ? { enabled: true, expectedVersion: version.current, localTime: time, timeZone: zone, weekdays: selectedDays } : { enabled: false, expectedVersion: version.current }); }
    catch (e) { if (e instanceof ApiClientError && e.isCancel) return; const changed = e instanceof ApiClientError && e.status === 409; setConflict(changed); setError(changed ? t('briefing.conflict') : toErrorMessage(e, t('briefing.failed'))); if (changed) onConflict(); }
  };
  return <Dialog open onOpenChange={next => { if (!next && !busy) onCancel(); }}><DialogContent className="max-w-[460px]">
    <DialogHeader><DialogTitle>{t('briefing.settingsTitle')}</DialogTitle><DialogDescription>{t('briefing.defaultOff')}</DialogDescription></DialogHeader>
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={event => { event.preventDefault(); void submit(); }}><DialogBody className="space-y-4">
      <label className="flex items-center justify-between gap-4"><span><b className="block text-sm">{t('briefing.title')}</b><span className="mt-1 block text-xs text-muted-foreground">{t('briefing.enableHint')}</span></span><input type="checkbox" role="switch" aria-label={t('briefing.enable')} checked={enabled} disabled={busy || !writable} onChange={event => { setEnabled(event.target.checked); setError(''); }} className="h-4 w-4 accent-primary" /></label>
      <div className="grid gap-3 sm:grid-cols-[110px_minmax(0,1fr)]"><div className="space-y-2"><label htmlFor={`${id}-time`} className="text-xs text-muted-foreground">{t('briefing.time')}</label><Input id={`${id}-time`} type="time" value={time} disabled={!enabled || busy || !writable} onChange={event => { setTime(event.target.value); setError(''); }} /></div><div className="space-y-2"><label htmlFor={`${id}-zone`} className="text-xs text-muted-foreground">{t('briefing.zone')}</label><select id={`${id}-zone`} value={zone} disabled={!enabled || busy || !writable} onChange={event => { setZone(event.target.value); setError(''); }} className="h-10 w-full rounded-md border bg-background px-2 text-xs disabled:opacity-50"><option value="">{t('briefing.chooseZone')}</option>{options.map(value => <option key={value} value={value}>{value === 'Asia/Shanghai' ? t('briefing.zoneChina') : value === 'Europe/Berlin' ? t('briefing.zoneGermany') : value === 'America/New_York' ? t('briefing.zoneNewYork') : value.replaceAll('_', ' ')}</option>)}</select></div></div>
      <fieldset disabled={!enabled || busy || !writable} className="space-y-2 disabled:opacity-50"><legend className="mb-2 text-xs text-muted-foreground">{t('briefing.days')}</legend><div className="flex flex-wrap gap-1.5">{weekdays.map(day => <label key={day} className="cursor-pointer"><input type="checkbox" checked={selectedDays.includes(day)} onChange={event => { setDays(old => event.target.checked ? [...old, day].sort() : old.filter(d => d !== day)); setError(''); }} className="peer sr-only" /><span className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-2 py-2 text-xs peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-ring">{t(`briefing.day${day}`)}</span></label>)}</div></fieldset>
      {error ? <p role="alert" className="text-xs leading-relaxed text-destructive">{error}</p> : null}<p className="text-xs text-muted-foreground">{t('briefing.noSend')}</p>
      </DialogBody><DialogFooter className="shrink-0 pt-3"><Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t('common.cancel')}</Button><Button type="submit" loading={busy} disabled={conflict || !writable}>{t('common.save')}</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>;
}
