import * as React from 'react';
import { MessageCircle, X } from 'lucide-react';
import { useUiStore } from '@/store/ui.store';
import { useI18n } from '@/i18n';
import { useAuthStore } from '@/store/auth.store';
import { useProjectStore } from '@/store/project.store';
import { clampCompanion, useCompanionState } from './companion-state';
import { CompanionBriefing } from './companion-briefing';
import './agent-companion.css';

const measureViewport = () => ({ width: window.visualViewport?.width ?? window.innerWidth, height: window.visualViewport?.height ?? window.innerHeight });
function useViewport() {
  const [size, setSize] = React.useState(measureViewport);
  React.useEffect(() => {
    const resize = () => setSize(measureViewport());
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    return () => { window.removeEventListener('resize', resize); window.visualViewport?.removeEventListener('resize', resize); };
  }, []);
  return size;
}

const DIALOG_SELECTOR = '[data-ui="dialog"][data-state="open"], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]';
function hasBlockingDialog(): boolean {
  const nodes = document.querySelectorAll(DIALOG_SELECTOR);
  for (const node of nodes) {
    if (node.id === 'agent-companion-panel') continue;
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return true;
  }
  return false;
}

function useDialogOcclusion(): boolean {
  const [dodged, setDodged] = React.useState(() => (typeof document !== 'undefined' ? hasBlockingDialog() : false));
  React.useEffect(() => {
    let raf = 0;
    const check = () => {
      raf = 0;
      setDodged(hasBlockingDialog());
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(check);
    };
    check();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-state', 'data-ui', 'role', 'style', 'class'],
    });
    window.addEventListener('resize', schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);
  return dodged;
}

export function AgentCompanion() {
  const { t } = useI18n();
  const open = useUiStore(s => s.agentOpen), setOpen = useUiStore(s => s.setAgentOpen);
  const { position, hidden, activity, move, hide } = useCompanionState();
  const dialogDodged = useDialogOcclusion();
  const viewport = useViewport(), point = clampCompanion(position, viewport.width, viewport.height);
  const drag = React.useRef<{ id: number; x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const ignoreClick = React.useRef(false);
  const button = React.useRef<HTMLButtonElement>(null);
  const user = useAuthStore(s => s.user), projectId = useProjectStore(s => s.activeProject?.id);
  const returnToPet = React.useCallback(() => button.current?.focus({ preventScroll: true }), []);
  const restore = React.useRef<HTMLButtonElement>(null);
  const wasOpen = React.useRef(open);
  const [visible, setVisible] = React.useState(!document.hidden);
  React.useEffect(() => {
    const change = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  React.useEffect(() => {
    if (open) hide(false);
    if (wasOpen.current && !open && !hidden) button.current?.focus({ preventScroll: true });
    if (hidden && !open) restore.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open, hidden, hide]);
  React.useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'a') {
        event.preventDefault(); useUiStore.getState().toggleAgent();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  const endDrag = () => { if (drag.current) ignoreClick.current = drag.current.moved; drag.current = null; };
  const active = activity === 'idle' && open ? 'ask' : activity;
  const frames = { idle: [0, 6, 1320], ask: [0, 6, 1380], working: [7, 6, 810], review: [6, 6, 1380], answer: [8, 6, 1260] }[active];
  const status = activity === 'working' ? t('companion.working') : activity === 'review' ? t('companion.review') : activity === 'answer' && !open ? t('companion.ready') : '';
  if (hidden && !open) return <button ref={restore} type="button" className="companion-restore" aria-label={t('companion.restore')} title={t('companion.restore')} onClick={() => { move(null); hide(false); setOpen(true); }}><MessageCircle className="h-5 w-5" aria-hidden /></button>;
  const briefingNode = user && projectId
    ? <CompanionBriefing key={JSON.stringify([user.id, projectId])} projectId={projectId} Frame={AgentCompanionFrame} allowBadge={!status && !open && !dialogDodged} point={point} writable={user.role !== 'viewer'} returnFocus={returnToPet} />
    : null;
  if (dialogDodged && !open) {
    return <>
      {briefingNode}
      <button
        type="button"
        className="companion-dodged no-print"
        data-companion-dodged="true"
        aria-label={t('companion.open')}
        title={t('companion.dodgedTitle')}
        onClick={() => setOpen(true)}
      >
        <MessageCircle className="h-4 w-4 shrink-0" aria-hidden />
        <span>{t('companion.dodged')}</span>
        {status ? <span className="companion-dodged-dot" aria-hidden /> : null}
      </button>
    </>;
  }
  return <div className="companion-dock no-print" style={{ left: point.x, top: point.y }} data-activity={activity}>
    {status && <span className="companion-status" role="status" style={{ maxWidth: Math.min(240, point.x + 84) }}>{status}</span>}
    {briefingNode}
    <button ref={button} type="button" className="companion-pet" aria-label={t('companion.open')} aria-expanded={open} aria-controls={open ? 'agent-companion-panel' : undefined} title={t('companion.move')}
      onClick={() => { if (ignoreClick.current) { ignoreClick.current = false; return; } setOpen(!open); }}
      onPointerDown={event => { if (event.button !== 0) return; ignoreClick.current = false; drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: point.x, top: point.y, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={event => { const d = drag.current; if (!d || event.pointerId !== d.id) return; const x = event.clientX - d.x, y = event.clientY - d.y; if (!d.moved && Math.hypot(x, y) < 6) return; d.moved = true; move(clampCompanion({ x: d.left + x, y: d.top + y }, viewport.width, viewport.height)); }}
      onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') ignoreClick.current = false; const delta: Record<string, [number, number]> = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }; if (event.key === 'Home') { event.preventDefault(); move(null); } else if (delta[event.key]) { event.preventDefault(); const [x, y] = delta[event.key]; move(clampCompanion({ x: point.x + x, y: point.y + y }, viewport.width, viewport.height)); } }}>
      <span aria-hidden className="companion-sprite" style={{ '--pet-row': frames[0], '--pet-count': frames[1], '--pet-duration': frames[2] + 'ms', animationPlayState: visible ? 'running' : 'paused' } as React.CSSProperties} />
    </button>
    <button type="button" className="companion-hide" aria-label={t('companion.hide')} title={t('companion.hide')} onClick={() => { setOpen(false); hide(true); }}><X className="h-3 w-3" aria-hidden /></button>
  </div>;
}

export function AgentCompanionFrame({ children, expanded, wide = false, limitHeight, title, onClose }: React.PropsWithChildren<{ expanded: boolean; wide?: boolean; limitHeight?: number; title: string; onClose: () => void }>) {
  const viewport = useViewport(), position = useCompanionState(s => s.position);
  const point = clampCompanion(position, viewport.width, viewport.height);
  const ref = React.useRef<HTMLDivElement>(null);
  const [height, setHeight] = React.useState(240);
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setHeight(element.getBoundingClientRect().height));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const width = Math.min(wide ? 520 : 360, viewport.width - 24);
  const maxHeight = Math.max(160, Math.min(viewport.height - 88, limitHeight ?? Infinity));
  const panelHeight = expanded ? Math.min(560, maxHeight) : Math.min(height, maxHeight);
  const above = point.y - panelHeight - 10;
  const top = above >= 12 ? above : point.y + 114 + panelHeight <= viewport.height - 12 ? point.y + 114 : Math.max(12, viewport.height - panelHeight - 12);
  return <div ref={ref} id="agent-companion-panel" role="dialog" aria-label={title} aria-modal="false" className="companion-panel no-print"
    onKeyDown={event => { if (event.key !== 'Escape' || event.defaultPrevented) return; const target = event.target as Element; if (target.closest('[role="menu"], [role="listbox"], [role="alertdialog"]') || target.closest('[role="dialog"]') !== event.currentTarget) return; event.preventDefault(); event.stopPropagation(); onClose(); }}
    style={{ width, height: expanded ? panelHeight : undefined, maxHeight,
      left: Math.max(12, Math.min(viewport.width - width - 12, point.x + 96 - width)),
      top }}>
    {children}
  </div>;
}
