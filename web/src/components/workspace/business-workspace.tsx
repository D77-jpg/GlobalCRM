import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider, Outlet, useBlocker, useLocation, useNavigate } from 'react-router-dom';
import { Columns2, Eraser, PanelLeft, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/auth.store';
import { useProjectStore } from '@/store/project.store';
import { PageStoresContext, type PageStores } from '@/lib/page-store';
import { apiGet } from '@/lib/api';
import {
  businessPath,
  compactModuleTabs,
  isObjectTab,
  newTab,
  restoreSession,
  serializeSession,
  tabKey,
  tabKind,
  WORKSPACE_STORAGE_PREFIX as PREFIX,
  type WorkSession,
  type WorkTab,
} from '@/lib/workspace-model';
import { useI18n } from '@/i18n';
import { NAV_ITEMS } from '@/components/layout/navigation';
import { ErrorBoundary } from '@/components/common/error-boundary';
import { TooltipProvider } from '@/components/ui/popover';
import { WorkspacePageContext, type WorkspacePage } from './workspace-context';
import { cn } from '@/lib/utils';

type MemoryRouter = ReturnType<typeof createMemoryRouter>;
type Instance = { router?: MemoryRouter; root?: Root; dirty: Set<string>; title: string; scroll: number; allowed: boolean; checking: boolean; generation: number };
function accessPath(path: string): string | null {
  const url = new URL(path, window.location.origin), id = url.searchParams.get('id');
  if (/^\/customers\/[a-f\d]{24}$/i.test(url.pathname)) return url.pathname;
  if (url.pathname === '/mail' && id && /^[a-f\d]{24}$/i.test(id)) return `/mail/${id}?direction=${url.searchParams.get('direction') === 'outbound' ? 'outbound' : 'inbound'}`;
  const quote = url.searchParams.get('quotationId');
  if (url.pathname === '/quotations' && quote && /^[a-f\d]{24}$/i.test(quote)) return `/quotations/${quote}`;
  return null;
}

export function BusinessWorkspace(): React.JSX.Element {
  const userId = useAuthStore(s => s.user?.id);
  const projectId = useProjectStore(s => s.activeProject?.id);
  return <WorkPages key={`${userId}:${projectId}`} storageKey={`${PREFIX}${userId}:${projectId}`} />;
}

function WorkPages({ storageKey }: { storageKey: string }): React.JSX.Element {
  const { t } = useI18n();
  const location = useLocation(), navigate = useNavigate();
  const path = location.pathname + location.search + location.hash;
  const isBusiness = Boolean(businessPath(path));
  const tabStrip = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState<WorkSession>(() => {
    let raw = null; try { raw = sessionStorage.getItem(storageKey); } catch { /* optional */ }
    return compactModuleTabs(restoreSession(raw, isBusiness ? path : '/'));
  });
  const current = React.useRef(state); current.current = state;
  const previousActive = React.useRef<string | null>(null);
  React.useEffect(() => { tabStrip.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [state.activeId]);
  const instances = React.useRef(new Map<string, Instance>());
  const blocker = useBlocker(({nextLocation}) => useAuthStore.getState().status === 'authenticated'
    && /^\/(?:login|reset-password|pricing|help|legal|oauth\/authorize)(?:\/|$)/.test(nextLocation.pathname)
    && [...instances.current.values()].some(item=>item.dirty.size));
  React.useEffect(()=>{ if(blocker.state==='blocked'){if(window.confirm(t('workspace.leave')))blocker.proceed();else blocker.reset();} },[blocker,t]);
  const [, redraw] = React.useReducer(n => n + 1, 0);
  const instance = React.useCallback((id: string) => {
    let value = instances.current.get(id);
    if (!value) { value = { dirty: new Set(), title: '', scroll: current.current.tabs.find(tab=>tab.id===id)?.scroll ?? 0, allowed: false, checking: false, generation: 0 }; instances.current.set(id, value); }
    return value;
  }, []);
  const apply = React.useCallback((next: WorkSession) => {
    next = { ...next, tabs: next.tabs.map(tab=>({ ...tab, scroll: instances.current.get(tab.id)?.scroll ?? tab.scroll })) };
    current.current = next; setState(next);
    try { sessionStorage.setItem(storageKey, serializeSession(next)); } catch { /* disabled/full storage does not lose live pages */ }
  }, [storageKey]);
  const checkAccess = React.useCallback(async (tab: WorkTab) => {
    const item = instance(tab.id), generation = ++item.generation;
    item.checking = true; item.allowed = false; redraw();
    try {
      const record = await apiGet<{name?:string;mail?:{subject?:string};quotationNo?:string}>(accessPath(tab.path) ?? '/auth/me');
      if (generation === item.generation) {
        item.allowed = true;
        const title = tab.path.startsWith('/customers/') ? record.name : tab.path.startsWith('/mail?') ? record.mail?.subject : record.quotationNo;
        if (title) item.title = title.slice(0,160);
      }
    } catch { if (generation === item.generation) item.allowed = false; }
    finally { if (generation === item.generation) { item.checking = false; redraw(); } }
  }, [instance]);
  const focus = React.useCallback((id: string, updateUrl = true) => {
    const value = current.current, tab = value.tabs.find(item => item.id === id);
    if (!tab) return;
    if (value.activeId !== id) previousActive.current = value.activeId;
    const alreadyVisible = value.leftId === id || value.rightId === id;
    const next = { ...value, activeId: id,
      leftId: alreadyVisible ? value.leftId : value.rightId && value.activeId === value.rightId ? value.leftId : id,
      rightId: alreadyVisible ? value.rightId : value.rightId && value.activeId === value.rightId ? id : value.rightId };
    apply(next);
    if (!alreadyVisible || !instance(id).allowed) void checkAccess(tab);
    if (updateUrl) void navigate(tab.path);
  }, [apply, navigate, checkAccess, instance]);
  const open = React.useCallback((target: string, updateUrl = true) => {
    const safe = businessPath(target);
    if (!safe) { void navigate(target); return; }
    const value = current.current;
    const nextKey = tabKey(safe);
    const existing = value.tabs.find(tab => tab.key === nextKey);
    if (existing) {
      if (existing.path !== safe) {
        apply({ ...value, tabs: value.tabs.map(tab => tab.id === existing.id ? { ...tab, path: safe } : tab) });
        const router = instance(existing.id).router;
        if (router) void router.navigate(safe).then(() => {
          const actual = router.state.location, actualPath = actual.pathname + actual.search + actual.hash;
          if (actualPath !== safe) { const now = current.current; apply({ ...now, tabs: now.tabs.map(tab => tab.id === existing.id ? { ...tab, path: actualPath } : tab) }); void navigate(actualPath, { replace: true }); }
        });
      }
      focus(existing.id, updateUrl);
      return;
    }

    // Option A: Sidebar/list modules reuse a single clean primary module slot so switching menus never spawns 10+ duplicate tabs.
    if (!isObjectTab(safe)) {
      const lockedSplitPartnerId = value.rightId
        ? (value.activeId === value.leftId ? value.rightId : value.leftId)
        : null;
      const activeTab = value.tabs.find(tab => tab.id === value.activeId);
      const reusableSlot =
        (activeTab && !isObjectTab(activeTab.path) && instance(activeTab.id).dirty.size === 0 ? activeTab : null)
        ?? value.tabs.find(tab => !isObjectTab(tab.path) && instance(tab.id).dirty.size === 0 && tab.id !== lockedSplitPartnerId);
      if (reusableSlot) {
        const slotItem = instance(reusableSlot.id);
        slotItem.title = '';
        slotItem.scroll = 0;
        const nextTabs = value.tabs.map(tab =>
          tab.id === reusableSlot.id ? { ...tab, path: safe, key: nextKey, scroll: 0 } : tab,
        );
        apply({ ...value, tabs: nextTabs });
        if (slotItem.router) {
          void slotItem.router.navigate(safe).then(() => {
            const panelEl = document.getElementById(`work-panel-${reusableSlot.id}`);
            const scroller = panelEl?.querySelector<HTMLElement>('.work-page-scroll');
            if (scroller) scroller.scrollTop = 0;
            const actual = slotItem.router?.state.location;
            if (!actual) return;
            const actualPath = actual.pathname + actual.search + actual.hash;
            if (actualPath !== safe) {
              const now = current.current;
              apply({ ...now, tabs: now.tabs.map(tab => tab.id === reusableSlot.id ? { ...tab, path: actualPath, key: tabKey(actualPath) } : tab) });
              void navigate(actualPath, { replace: true });
            }
          });
        }
        focus(reusableSlot.id, updateUrl);
        return;
      }
    }

    if (value.tabs.length >= 16) { toast.info(t('workspace.limit')); const active=value.tabs.find(tab=>tab.id===value.activeId); if(active)void navigate(active.path,{replace:true}); return; }
    const tab = newTab(safe);
    const nextTabs = isObjectTab(safe)
      ? [...value.tabs, tab]
      : [...value.tabs.filter(item => !isObjectTab(item.path)), tab, ...value.tabs.filter(item => isObjectTab(item.path))];
    apply({ ...value, tabs: nextTabs });
    focus(tab.id, updateUrl);
  }, [apply, focus, instance, navigate, t]);
  const openRef = React.useRef(open); openRef.current = open;
  // Outer browser history and sidebar select a page; each page owns its memory history.
  React.useEffect(() => {
    if (!isBusiness) return;
    const safe = businessPath(path);
    const active = current.current.tabs.find(tab => tab.id === current.current.activeId);
    if (active?.path !== safe) openRef.current(path, false);
    if (safe && safe !== path) void navigate(safe, { replace: true });
  }, [path, location.key, isBusiness, navigate]);
  React.useEffect(() => {
    for (const tab of current.current.tabs) if (accessPath(tab.path) || tab.id===current.current.leftId || tab.id===current.current.rightId) void checkAccess(tab);
  }, [checkAccess]);
  React.useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (useAuthStore.getState().status === 'authenticated' && [...instances.current.values()].some(item => item.dirty.size)) { event.preventDefault(); event.returnValue = ''; }
    };
    const recheck = () => {
      if (document.hidden) return;
      for (const id of [current.current.leftId, current.current.rightId]) {
        const tab = current.current.tabs.find(row => row.id === id);
        if (tab) void checkAccess(tab);
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('focus', recheck);
    return () => { window.removeEventListener('beforeunload', beforeUnload); window.removeEventListener('focus', recheck); };
  }, [checkAccess]);
  const close = (id: string) => {
    if (instance(id).dirty.size && !window.confirm(t('workspace.leave'))) return;
    const value = current.current;
    const tabs = value.tabs.filter(tab => tab.id !== id);
    if (!tabs.length) tabs.push(newTab('/'));
    const leftId = value.leftId === id ? value.rightId && value.rightId !== id ? value.rightId : tabs[Math.max(0, value.tabs.findIndex(tab => tab.id === id) - 1)]?.id ?? tabs[0].id : value.leftId;
    const rightId = value.rightId === id || value.rightId === leftId ? null : value.rightId;
    const activeId = value.activeId === id ? leftId : value.activeId;
    apply({ tabs, leftId, rightId, activeId });
    instances.current.delete(id);
    if (activeId !== value.activeId) { const next = tabs.find(tab => tab.id === activeId)!; void checkAccess(next); void navigate(next.path); }
  };
  const clearObjectTabs = () => {
    const value = current.current;
    const objectTabs = value.tabs.filter(tab => isObjectTab(tab.path));
    if (!objectTabs.length) return;
    const cleanIds = new Set(objectTabs.filter(tab => instance(tab.id).dirty.size === 0).map(tab => tab.id));
    const skippedDirty = objectTabs.length - cleanIds.size;
    if (!cleanIds.size) {
      toast.info(t('workspaceTabs.clearObjectsSkipped', { count: skippedDirty }));
      return;
    }
    const tabs = value.tabs.filter(tab => !cleanIds.has(tab.id));
    if (!tabs.length) tabs.push(newTab('/'));
    for (const id of cleanIds) instances.current.delete(id);
    const activeId = tabs.some(tab => tab.id === value.activeId) ? value.activeId : tabs[0].id;
    const rightId = value.rightId && tabs.some(tab => tab.id === value.rightId) && value.rightId !== activeId ? value.rightId : null;
    const leftId = tabs.some(tab => tab.id === value.leftId) && value.leftId !== rightId ? value.leftId : activeId;
    apply({ tabs, leftId, rightId, activeId });
    if (activeId !== value.activeId) {
      const next = tabs.find(tab => tab.id === activeId)!;
      void checkAccess(next);
      void navigate(next.path);
    }
    if (skippedDirty > 0) {
      toast.info(t('workspaceTabs.clearObjectsSkipped', { count: skippedDirty }));
    }
  };
  const toggleSplit = () => {
    const value = current.current;
    if (value.rightId) { apply({ ...value, leftId: value.activeId, rightId: null }); return; }
    const other = value.tabs.find(tab=>tab.id===previousActive.current && tab.id!==value.activeId)
      ?? [...value.tabs].reverse().find(tab => tab.id !== value.activeId);
    if (!other) return;
    apply({ ...value, leftId: value.activeId, rightId: other.id }); void checkAccess(other);
  };
  const routeChanged = React.useCallback((id: string, target: string) => {
    if (!businessPath(target)) { openRef.current(target); return; }
    const value = current.current, old = value.tabs.find(tab => tab.id === id);
    if (!old || old.path === target) return;
    apply({ ...value, tabs: value.tabs.map(tab => tab.id === id ? { ...tab, path: target, key: tabKey(target) } : tab) });
    if (value.activeId === id) void navigate(target, { replace: true });
  }, [apply, navigate]);
  const label = (tab: WorkTab) =>
    instance(tab.id).title
    || (tab.path === '/'
      ? t('daily.title')
      : tab.path === '/?view=overview'
        ? t('dashboard.title')
        : t(NAV_ITEMS.find(item => item.to !== '/' && tab.path.startsWith(item.to))?.labelKey ?? 'workspace.loading'));
  const persistScroll = React.useCallback((id: string, top: number) => {
    instance(id).scroll = top;
    const value = current.current;
    try { sessionStorage.setItem(storageKey, serializeSession({ ...value, tabs: value.tabs.map(tab => tab.id === id ? { ...tab, scroll: top } : tab) })); } catch { /* optional */ }
  }, [instance, storageKey]);

  const moduleTabs = state.tabs.filter(tab => !isObjectTab(tab.path));
  const objectTabs = state.tabs.filter(tab => isObjectTab(tab.path));
  const dotClass = (tab: WorkTab, isDirty: boolean) => {
    if (isDirty) return 'bg-amber-500 ring-2 ring-amber-500/25';
    const kind = tabKind(tab.path);
    if (kind === 'customer') return 'bg-indigo-500';
    if (kind === 'quotation') return 'bg-amber-500';
    if (kind === 'mail') return 'bg-emerald-500';
    return 'bg-muted-foreground/55';
  };
  const renderTab = (tab: WorkTab, canClose: boolean) => {
    const isActive = state.activeId === tab.id;
    const isDirty = instance(tab.id).dirty.size > 0;
    const isObject = isObjectTab(tab.path);
    return (
      <div
        key={tab.id}
        data-tab-kind={tabKind(tab.path)}
        className={cn(
          'group flex h-7 shrink-0 items-center rounded-md border text-xs transition-colors',
          isActive
            ? isObject
              ? 'border-foreground/75 bg-card text-foreground shadow-xs'
              : 'border-border bg-muted/75 text-foreground font-medium'
            : 'border-transparent text-muted-foreground hover:border-border/60 hover:bg-muted/45 hover:text-foreground',
          canClose ? 'pr-0.5' : '',
        )}
      >
        <button
          type="button"
          role="tab"
          id={`work-tab-${tab.id}`}
          aria-controls={`work-panel-${tab.id}`}
          aria-selected={isActive}
          tabIndex={isActive ? 0 : -1}
          onClick={() => focus(tab.id)}
          className={cn(
            'flex h-full max-w-48 items-center gap-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            canClose ? 'pl-2.5 pr-1' : 'px-2.5',
            isActive && 'font-medium',
          )}
        >
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dotClass(tab, isDirty))} aria-hidden />
          <span className="truncate">{label(tab)}</span>
          {isDirty ? <span className="sr-only">{t('workspace.unsaved')}</span> : null}
        </button>
        {canClose ? (
          <button
            type="button"
            aria-label={t('workspace.close', { title: label(tab) })}
            onClick={() => close(tab.id)}
            className={cn(
              'flex h-5 w-5 shrink-0 items-center justify-center rounded transition-opacity hover:bg-muted-foreground/15 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              isActive ? 'opacity-80 hover:opacity-100' : 'opacity-45 group-hover:opacity-100',
            )}
          >
            <X className="h-3 w-3" />
          </button>
        ) : null}
      </div>
    );
  };

  return <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    <div hidden={!isBusiness} className="shrink-0 border-b bg-background/95 px-3 sm:px-5" data-testid="workspace-tabbar">
      <div className="flex h-10 min-w-0 items-center gap-2">
        <div
          ref={tabStrip}
          role="tablist"
          aria-label={t('workspace.tabs')}
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onWheel={event => {
            if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && event.currentTarget.scrollWidth > event.currentTarget.clientWidth) {
              event.currentTarget.scrollLeft += event.deltaY;
            }
          }}
          onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')];
            const index = buttons.indexOf(event.target as HTMLButtonElement);
            if (index < 0) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
            buttons[next]?.focus();
            buttons[next]?.click();
          }}
        >
          {moduleTabs.map(tab => renderTab(tab, moduleTabs.length > 1))}
          {moduleTabs.length > 0 && objectTabs.length > 0 ? (
            <span className="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden />
          ) : null}
          {objectTabs.map(tab => renderTab(tab, true))}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {objectTabs.length > 0 ? (
            <button
              type="button"
              data-testid="workspace-clear-objects"
              onClick={clearObjectTabs}
              title={t('workspaceTabs.clearObjectsTitle')}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border/80 bg-card px-2 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Eraser className="h-3 w-3" aria-hidden />
              <span>{t('workspaceTabs.clearObjects')}</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={toggleSplit}
            disabled={state.tabs.length < 2}
            aria-pressed={Boolean(state.rightId)}
            title={t(state.rightId ? 'workspace.single' : 'workspace.split')}
            className="hidden h-7 shrink-0 items-center gap-1.5 rounded-md border border-border/80 bg-card px-2.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 lg:inline-flex"
          >
            {state.rightId ? <PanelLeft className="h-3.5 w-3.5" /> : <Columns2 className="h-3.5 w-3.5" />}
            <span>{t(state.rightId ? 'workspace.single' : 'workspace.split')}</span>
          </button>
        </div>
      </div>
    </div>
    <div hidden={!isBusiness} className={cn('work-pages min-h-0 flex-1', isBusiness && 'flex')}>
      {state.tabs.map(tab => {
        const visible = isBusiness && (tab.id === state.leftId || tab.id === state.rightId);
        // Only mount a restored tab when first opened. Live pages then stay mounted.
        const item = instance(tab.id);
        return <WorkPane key={tab.id} tab={tab} item={item} visible={visible} focused={state.activeId === tab.id}
          side={tab.id === state.rightId ? 'right' : 'left'} split={Boolean(state.rightId)}
          focus={() => { if (current.current.activeId !== tab.id) focus(tab.id); }} open={open}
          changed={routeChanged} redraw={redraw} scroll={persistScroll} retry={() => void checkAccess(tab)} />;
      })}
    </div>
    {!isBusiness && <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 lg:px-7 xl:px-8"><div className="mx-auto w-full min-w-0 max-w-[var(--workspace-content-width)]"><Outlet /></div></div>}
  </div>;
}

function WorkPane({ tab, item, visible, focused, side, split, focus, open, changed, redraw, scroll, retry }: {
  tab: WorkTab; item: Instance; visible: boolean; focused: boolean; side: 'left' | 'right'; split: boolean;
  focus: () => void; open: (path: string) => void; changed: (id: string, path: string) => void; redraw: () => void;
  scroll: (id: string, top: number) => void; retry: () => void;
}): React.JSX.Element {
  const { t } = useI18n();
  const mount = React.useRef<HTMLDivElement>(null);
  const [ready, setReady] = React.useState(false);
  const callbacks = React.useRef({ open, changed, redraw, scroll }); callbacks.current = { open, changed, redraw, scroll };
  const scope = React.useMemo<WorkspacePage>(() => ({
    id: tab.id, visible, focused, layer: null,
    open: path => callbacks.current.open(path),
    title: title => { if (item.title !== title) { item.title = title; callbacks.current.redraw(); } },
    dirty: (source, dirty) => { const old = item.dirty.size; if (dirty) item.dirty.add(source); else item.dirty.delete(source); if (old !== item.dirty.size) callbacks.current.redraw(); },
  }), [tab.id, item, visible, focused]);
  const latestScope = React.useRef(scope); latestScope.current = scope;
  React.useEffect(() => {
    if (!mount.current || item.root || !visible || !item.allowed) return;
    const element = mount.current;
    let disposed = false;
    void import('@/router').then(({ workspaceRoutes }) => {
      if (disposed) return;
      const router = createMemoryRouter([{ element: <PageBridge changed={target => callbacks.current.changed(tab.id, target)} />, children: workspaceRoutes() }], { initialEntries: [tab.path] });
      item.router = router; item.root = createRoot(element);
      item.root.render(<PageRoot router={router} scope={latestScope.current} initialScroll={tab.scroll} onScroll={top => callbacks.current.scroll(tab.id, top)} />);
      setReady(true);
    });
    return () => { disposed = true; };
  }, [item, item.allowed, tab.id, tab.path, tab.scroll, visible]);
  React.useEffect(() => { if (item.root && item.router) item.root.render(<PageRoot router={item.router} scope={scope} initialScroll={tab.scroll} onScroll={top => callbacks.current.scroll(tab.id, top)} />); }, [scope, item, tab.id, tab.scroll, ready]);
  React.useEffect(() => () => {
    const root = item.root, router = item.router;
    item.root = undefined; item.router = undefined; item.generation++;
    // React roots must be disposed after the host's commit finishes.
    queueMicrotask(() => { root?.unmount(); router?.dispose(); });
  }, [item]);
  return <section id={`work-panel-${tab.id}`} role="tabpanel" aria-labelledby={`work-tab-${tab.id}`} hidden={!visible}
    style={{ order: side === 'left' ? 0 : 1 }}
    data-workspace-pane={tab.id} data-side={side} data-focused={focused || undefined}
    className={cn('work-pane relative min-h-0 min-w-0 flex-1 overflow-hidden', visible && 'flex flex-col', split && side === 'right' && 'work-pane-secondary border-l')}
    onPointerDownCapture={focus} onFocusCapture={focus} onClickCapture={event => {
      const anchor = (event.target as Element).closest('a');
      if (!anchor || anchor.target || anchor.download || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const target = new URL(anchor.href, window.location.origin);
      if (target.origin !== window.location.origin || anchor.getAttribute('href')?.startsWith('#')) return;
      const path = target.pathname + target.search + target.hash;
      if (tabKey(path) !== tabKey(tab.path)) { event.preventDefault(); event.stopPropagation(); open(path); }
    }}>
    <div ref={mount} hidden={!item.allowed || item.checking} className="work-page-mount min-h-0 min-w-0 flex-1" />
    {visible && (item.checking || !item.allowed) && <div role="status" className="flex min-h-40 flex-1 flex-col items-center justify-center gap-4 p-6 text-sm text-muted-foreground">
      {item.checking ? t('workspace.loading') : <>{t('workspace.denied')}<button className="min-h-11 rounded-md border px-4 text-foreground" onClick={retry}>{t('workspace.retry')}</button></>}
    </div>}
  </section>;
}
function PageBridge({ changed }: { changed: (path: string) => void }): React.JSX.Element {
  const location = useLocation();
  React.useEffect(() => { changed(location.pathname + location.search + location.hash); }, [location, changed]);
  return <Outlet />;
}
function PageRoot({ router, scope, initialScroll, onScroll }: { router: MemoryRouter; scope: WorkspacePage; initialScroll: number; onScroll: (top: number) => void }): React.JSX.Element {
  const [stores] = React.useState<PageStores>(() => ({ stores: new Map(), dispose: new Set() }));
  const [layer, setLayer] = React.useState<HTMLDivElement | null>(null);
  const view = React.useRef<HTMLDivElement>(null);
  const initial = React.useRef(initialScroll);
  React.useEffect(() => () => { for (const dispose of stores.dispose) dispose(); stores.stores.clear(); }, [stores]);
  React.useEffect(() => {
    if (!view.current || initial.current <= 0) return;
    const observer = new ResizeObserver(() => {
      if (view.current && view.current.scrollHeight > initial.current) { view.current.scrollTop = initial.current; initial.current = 0; observer.disconnect(); }
    });
    if (view.current.firstElementChild) observer.observe(view.current.firstElementChild);
    return () => observer.disconnect();
  }, []);
  const context = React.useMemo(() => ({ ...scope, layer }), [scope, layer]);
  React.useEffect(() => {
    if (!layer || !view.current) return;
    const content = view.current;
    const update = () => { content.inert = Boolean(layer.querySelector('[role="dialog"]')); };
    const observer = new MutationObserver(update);observer.observe(layer,{childList:true,subtree:true});update();
    return () => { observer.disconnect();content.inert=false; };
  }, [layer]);
  const isFullBleed = router.state.location.pathname.startsWith('/outreach-automation');
  return <WorkspacePageContext.Provider value={context}><PageStoresContext.Provider value={stores}>
    <ErrorBoundary><TooltipProvider delayDuration={250}>
      <div ref={view} className={isFullBleed ? 'work-page-scroll h-full min-w-0 overflow-y-auto' : 'work-page-scroll h-full min-w-0 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 lg:px-7 xl:px-8'} onScroll={event => onScroll(event.currentTarget.scrollTop)}>
        <div className={isFullBleed ? 'w-full min-w-0' : 'mx-auto w-full min-w-0 max-w-[var(--workspace-content-width)]'}><RouterProvider router={router} /></div>
      </div>
      <div ref={setLayer} className="work-page-layer pointer-events-none absolute inset-0 z-40" />
    </TooltipProvider></ErrorBoundary>
  </PageStoresContext.Provider></WorkspacePageContext.Provider>;
}
