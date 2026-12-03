/** Only route positions are persisted. Never persist form values, mail or credentials. */
export interface WorkTab { id: string; path: string; key: string; scroll: number }
export interface WorkSession { tabs: WorkTab[]; activeId: string; leftId: string; rightId: string | null }
export const WORKSPACE_STORAGE_PREFIX = 'globalcrm:work-pages:';
export function clearWorkspaceSessions(): void {
  try { for (const key of Object.keys(sessionStorage)) if (key.startsWith(WORKSPACE_STORAGE_PREFIX)) sessionStorage.removeItem(key); } catch { /* optional storage */ }
}
const SAFE_QUERY = new Set(['id', 'customerId', 'quotationId', 'rfqId', 'view', 'folder', 'filter', 'direction', 'inquiry', 'customer', 'conversation', 'platform']);
const BUSINESS_PATH = /^(?:\/|\/customers(?:\/[^/]+)?|\/mail|\/inbox|\/channels|\/social-workbench|\/quotations|\/letters|\/prospecting|\/outreach-automation|\/customs|\/knowledge|\/products|\/templates)$/;

export function businessPath(input: string): string | null {
  if (!input.startsWith('/') || input.startsWith('//') || input.includes('\\') || [...input].some(c => c.charCodeAt(0) < 32)) return null;
  try {
    const url = new URL(input, 'https://workspace.invalid');
    if (url.origin !== 'https://workspace.invalid' || !BUSINESS_PATH.test(url.pathname) || /%2f|%5c/i.test(url.pathname)) return null;
    if (url.pathname === '/inbox' && !url.searchParams.has('inquiry') && !['inquiries','drafts'].includes(url.searchParams.get('filter') || '')) return url.searchParams.get('filter') === 'channels' ? '/channels' : '/mail';
    return url.pathname + url.search + url.hash;
  } catch { return null; }
}
export function storedPath(input: string): string | null {
  const safe = businessPath(input);
  if (!safe) return null;
  const url = new URL(safe, 'https://workspace.invalid');
  for (const key of [...url.searchParams.keys()]) if (!SAFE_QUERY.has(key)) url.searchParams.delete(key);
  return url.pathname + url.search + (/^#[a-z][\w-]{0,60}$/i.test(url.hash) ? url.hash : '');
}
export function tabKey(input: string): string {
  const url = new URL(input, 'https://workspace.invalid'), p = url.searchParams;
  if (/^\/customers\/[^/]+$/.test(url.pathname)) return url.pathname;
  if (url.pathname === '/') return p.get('view') === 'overview' ? 'overview' : 'today';
  if (url.pathname === '/mail') return p.get('id') ? `mail:${p.get('direction') === 'outbound' ? 'outbound' : 'inbound'}:${p.get('id')}` : 'mail';
  if (url.pathname === '/quotations') return p.get('quotationId') ? `quotation:${p.get('quotationId')}` : p.get('rfqId') ? `rfq:${p.get('rfqId')}` : `quotations:${p.get('customerId') || ''}`;
  if (url.pathname === '/inbox' && p.get('inquiry')) return `inquiry:${p.get('inquiry')}`;
  if (url.pathname === '/channels' && p.get('conversation')) return `channel:${p.get('conversation')}`;
  return url.pathname;
}
export type TabKind = 'module' | 'customer' | 'quotation' | 'mail';

export function tabKind(input: string): TabKind {
  try {
    const url = new URL(input, 'https://workspace.invalid'), p = url.searchParams;
    if (/^\/customers\/[^/]+$/.test(url.pathname)) return 'customer';
    if (url.pathname === '/quotations' && (p.has('quotationId') || p.has('rfqId'))) return 'quotation';
    if (
      (url.pathname === '/mail' && p.has('id')) ||
      (url.pathname === '/inbox' && p.has('inquiry')) ||
      (url.pathname === '/channels' && p.has('conversation'))
    ) {
      return 'mail';
    }
    return 'module';
  } catch {
    return 'module';
  }
}

export function isObjectTab(input: string): boolean {
  return tabKind(input) !== 'module';
}

/** Keep at most one primary module slot (plus active split partner if any) and all object tabs on startup. */
export function compactModuleTabs(session: WorkSession): WorkSession {
  const keepIds = new Set<string>();
  const activeTab = session.tabs.find((t) => t.id === session.activeId);
  const splitPartnerId = session.rightId
    ? (session.activeId === session.leftId ? session.rightId : session.leftId)
    : null;
  if (splitPartnerId) keepIds.add(splitPartnerId);

  let primaryModuleId: string | null = null;
  if (activeTab && !isObjectTab(activeTab.path)) {
    primaryModuleId = activeTab.id;
  } else {
    const firstMod = session.tabs.find((t) => !isObjectTab(t.path));
    if (firstMod) primaryModuleId = firstMod.id;
  }
  if (primaryModuleId) keepIds.add(primaryModuleId);

  const tabs = session.tabs.filter((t) => isObjectTab(t.path) || keepIds.has(t.id));
  if (!tabs.length) {
    const fallback = newTab('/');
    return { tabs: [fallback], activeId: fallback.id, leftId: fallback.id, rightId: null };
  }
  // Place module tab(s) cleanly before object tabs for stable visual grouping.
  const ordered = [
    ...tabs.filter((t) => !isObjectTab(t.path)),
    ...tabs.filter((t) => isObjectTab(t.path)),
  ];
  const activeId = ordered.some((t) => t.id === session.activeId) ? session.activeId : ordered[0].id;
  const rightId = session.rightId && ordered.some((t) => t.id === session.rightId) ? session.rightId : null;
  const leftId =
    session.leftId && ordered.some((t) => t.id === session.leftId)
      ? session.leftId
      : activeId;
  return {
    tabs: ordered,
    activeId,
    leftId: rightId === activeId || leftId === activeId ? leftId : activeId,
    rightId: rightId === leftId ? null : rightId,
  };
}

export function newTab(path: string): WorkTab { return { id: crypto.randomUUID(), path, key: tabKey(path), scroll: 0 }; }
export function restoreSession(raw: string | null, path: string): WorkSession {
  let saved: Partial<WorkSession> = {};
  try { const parsed: unknown = JSON.parse(raw || '{}'); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) saved = parsed as Partial<WorkSession>; } catch { /* invalid storage is disposable */ }
  const tabs: WorkTab[] = [], keys = new Set<string>(), ids = new Set<string>();
  if (Array.isArray(saved?.tabs)) for (const item of saved.tabs.slice(0, 16)) {
    if (!item || typeof item.path !== 'string') continue;
    const clean = storedPath(item.path);
    if (!clean || keys.has(tabKey(clean))) continue;
    keys.add(tabKey(clean));
    const id = typeof item.id === 'string' && /^[\w-]{1,80}$/.test(item.id) && !ids.has(item.id) ? item.id : crypto.randomUUID();
    ids.add(id);
    tabs.push({ ...newTab(clean), id,
      scroll: Number.isFinite(item.scroll) ? Math.max(0, Math.min(1000000, item.scroll)) : 0 });
  }
  path = businessPath(path) || '/';
  const key = tabKey(path);
  let active = tabs.find(t => t.key === key);
  if (!active) { active = newTab(path); tabs.push(active); }
  else active.path = path;
  const rightId = saved.rightId && tabs.some(t => t.id === saved.rightId) ? saved.rightId : null;
  const leftId = saved.leftId && tabs.some(t => t.id === saved.leftId) ? saved.leftId : active.id;
  return { tabs, activeId: active.id, leftId: rightId === active.id || leftId === active.id ? leftId : active.id, rightId: rightId === leftId ? null : rightId };
}
export function serializeSession(state: WorkSession): string {
  return JSON.stringify({ ...state, tabs: state.tabs.flatMap(tab => {
    const path = storedPath(tab.path);
    return path ? [{ id: tab.id, path, key: tabKey(path), scroll: tab.scroll }] : [];
  }) });
}
