import type { AgentContext, AgentSession } from '../types/models';

export function routeAgentContext(pathname: string, search: string): AgentContext {
  const params = new URLSearchParams(search);
  const quotationId = params.get('quotationId');
  if (pathname === '/quotations' && quotationId && /^[a-f\d]{24}$/i.test(quotationId)) {
    return { type: 'quotation', resourceId: quotationId };
  }
  const customer = /^\/customers\/([a-f\d]{24})(?:\/|$)/i.exec(pathname);
  if (customer?.[1]) return { type: 'customer', resourceId: customer[1] };
  if (pathname === '/mail' || pathname.startsWith('/mail/')) {
    const id = params.get('id');
    if (id && /^[a-f\d]{24}$/i.test(id)) return { type: 'mail', resourceId: id, direction: params.get('direction') === 'outbound' ? 'outbound' : 'inbound' };
  }
  return { type: 'global' };
}

export function agentContextKey(context: AgentContext): string {
  return `${context.type}:${context.type === 'global' ? '' : context.resourceId.toLowerCase()}:${context.type === 'mail' ? context.direction : ''}`;
}

export function sameAgentContext(left: AgentContext, right: AgentContext): boolean {
  return agentContextKey(left) === agentContextKey(right);
}

/** Manual history stays selected on reopening the same page. A different
 * business object restores its own conversation, never the previous quote. */
export function selectPageAgentSession(sessions: AgentSession[], activeId: string, context: AgentContext, routeChanged: boolean) {
  return (!routeChanged ? sessions.find(session => session.id === activeId) : undefined)
    ?? sessions.find(session => session.id === activeId && sameAgentContext(session.context, context))
    ?? sessions.find(session => sameAgentContext(session.context, context));
}
