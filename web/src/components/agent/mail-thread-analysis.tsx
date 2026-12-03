import {KnowledgeReviewPanel} from './knowledge-review';
import * as React from 'react';
import {
  AlertOctagon, Calculator, CheckCircle2, FileCheck2, Loader2, Mail, MessageSquareReply, Save, ShieldAlert, UserPlus, UserRoundCog,
} from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { CUSTOMER_STATUS_OPTIONS, FOLLOW_UP_METHOD_OPTIONS, FOLLOW_UP_RESULT_OPTIONS } from '@/constants';
import { apiGet, apiPost, apiPut, toErrorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useAuthStore } from '@/store/auth.store';
import { useUiStore } from '@/store/ui.store';
import type { AgentMailThreadAnalysis, CustomerStatus, FollowUpMethod, FollowUpResult, QuoteCheckResult } from '@/types';

type Approval = 'reply' | 'status' | 'followup';
function newKey(): string { return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
function localDateTime(value?: string | Date | null): string {
  if (!value) return '';
  const date = new Date(value); if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

const intentLabels: Record<string, string> = {
  inquiry: '产品咨询', quotation_request: '询价/报价', negotiation: '商务谈判', sample_request: '样品请求', order: '订单意向',
  support: '售后/支持', positive: '积极反馈', neutral: '一般沟通', unsubscribe: '退订', bounce: '退信', rejection: '明确拒绝', spam: '垃圾邮件', other: '其他',
};
const safetyLabels = { normal: '未发现停止营销信号', unsubscribe: '客户退订', bounce: '邮件退信', rejection: '客户明确拒绝', spam: '垃圾邮件' } as const;
const quoteStatusLabels: Record<string, { label: string; tone: 'developed' | 'warning' | 'destructive' | 'secondary' }> = {
  matched: { label: '一致', tone: 'developed' },
  catalog_missing: { label: '需补报价单', tone: 'warning' },
  product_missing: { label: '目录缺产品', tone: 'destructive' },
  quantity_missing: { label: '缺数量', tone: 'warning' },
  price_mismatch: { label: '价格不一致', tone: 'destructive' },
  below_catalog: { label: '低于目录价', tone: 'destructive' },
  review_required: { label: '需人工确认', tone: 'warning' },
};

function Evidence({ ids, analysis }: { ids: string[]; analysis: AgentMailThreadAnalysis }) {
  if (!ids.length) return <span className="text-[11px] text-muted-foreground">未提取到明确来源</span>;
  return <div className="mt-1 flex flex-wrap gap-1">{ids.map((id) => {
    const source = analysis.sources.find((item) => item.messageId === id);
    const label = source?.label ?? `邮件 ${id.slice(-6)}`;
    return <Badge key={id} variant="outline" className="max-w-full truncate text-[10px]" title={label}>{label}</Badge>;
  })}</div>;
}

export function MailThreadAnalysisView({ analysisId, onRecordsChanged }: { analysisId: string; onRecordsChanged: () => Promise<void> }): React.JSX.Element {
  const clearAnalysis = useUiStore((state) => state.clearAgentMailAnalysis);
  const openCustomerPreview = useUiStore((state) => state.openAgentCustomerPreview);
  const isAdmin = useAuthStore((state) => state.user?.role === 'admin');
  const previewKey = React.useRef(newKey());
  const [creatingPreview, setCreatingPreview] = React.useState(false);
  const [analysis, setAnalysis] = React.useState<AgentMailThreadAnalysis | null>(null);
  const [subject, setSubject] = React.useState(''); const [bodyText, setBodyText] = React.useState('');
  const [customerStatus, setCustomerStatus] = React.useState<CustomerStatus>('pending'); const [statusReason, setStatusReason] = React.useState('');
  const [method, setMethod] = React.useState<FollowUpMethod>('email'); const [result, setResult] = React.useState<FollowUpResult>('replied');
  const [followUpContent, setFollowUpContent] = React.useState(''); const [nextFollowUpAt, setNextFollowUpAt] = React.useState('');
  const [loading, setLoading] = React.useState(true); const [saving, setSaving] = React.useState(false); const [error, setError] = React.useState('');
  const [confirmAction, setConfirmAction] = React.useState<Approval | null>(null); const [reviewed, setReviewed] = React.useState(false);
  const [quoteCheck, setQuoteCheck] = React.useState<QuoteCheckResult | null>(null); const [checkingQuote, setCheckingQuote] = React.useState(false);

  const hydrate = React.useCallback((data: AgentMailThreadAnalysis) => {
    setAnalysis(data); setQuoteCheck(null); setSubject(data.replyDraft.subject); setBodyText(data.replyDraft.bodyText);
    setCustomerStatus(data.statusSuggestion.status); setStatusReason(data.statusSuggestion.reason);
    setMethod(data.followUpSuggestion.method); setResult(data.followUpSuggestion.result); setFollowUpContent(data.followUpSuggestion.content);
    setNextFollowUpAt(localDateTime(data.followUpSuggestion.nextFollowUpAt));
  }, []);
  React.useEffect(() => {
    let cancelled = false; setLoading(true); setError('');
    void apiGet<AgentMailThreadAnalysis>(`/agent/mail-analyses/${analysisId}`).then((data) => { if (!cancelled) hydrate(data); })
      .catch((reason) => { if (!cancelled) setError(toErrorMessage(reason, '邮件会话分析加载失败')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [analysisId, hydrate]);

  function changed(target: Approval, current: AgentMailThreadAnalysis): boolean {
    if (target === 'reply') return subject !== current.replyDraft.subject || bodyText !== current.replyDraft.bodyText;
    if (target === 'status') return customerStatus !== current.statusSuggestion.status || statusReason !== current.statusSuggestion.reason;
    return method !== current.followUpSuggestion.method || result !== current.followUpSuggestion.result || followUpContent !== current.followUpSuggestion.content || nextFollowUpAt !== localDateTime(current.followUpSuggestion.nextFollowUpAt);
  }
  async function saveEdits(target: Approval, current = analysis): Promise<AgentMailThreadAnalysis | null> {
    if (!current || !changed(target, current)) return current;
    const payload: Record<string, unknown> = { expectedVersion: current.version };
    if (target === 'reply') payload.replyDraft = { subject, bodyText };
    if (target === 'status') payload.statusSuggestion = { status: customerStatus, reason: statusReason };
    if (target === 'followup') payload.followUpSuggestion = { method, result, content: followUpContent, nextFollowUpAt: nextFollowUpAt ? new Date(nextFollowUpAt).toISOString() : null };
    setSaving(true); setError('');
    try {
      const updated = await apiPut<AgentMailThreadAnalysis>(`/agent/mail-analyses/${current.id}`, payload); hydrate(updated); await onRecordsChanged();
      toast.success('审批卡片编辑已保存'); return updated;
    } catch (reason) { setError(toErrorMessage(reason, '编辑保存失败')); return null; }
    finally { setSaving(false); }
  }
  async function runQuoteCheck() {
    if (!analysis || checkingQuote) return;
    setCheckingQuote(true); setError('');
    try {
      const result = await apiPost<QuoteCheckResult>('/agent/quote-checks', { analysisId: analysis.id });
      setQuoteCheck(result);
    } catch (reason) { setError(toErrorMessage(reason, '报价核对失败')); }
    finally { setCheckingQuote(false); }
  }
  async function createCustomerPreview() {
    if (!analysis || analysis.rootDirection !== 'inbound' || analysis.customerId || !isAdmin || creatingPreview) return;
    setCreatingPreview(true); setError('');
    try {
      const preview = await apiPost<{ id: string; sourceKind: 'mail'; sourceMailId: string }>(
        '/agent/mail-customer/previews', { mailId: analysis.rootMailId, idempotencyKey: previewKey.current },
      );
      if (preview.sourceKind !== 'mail' || preview.sourceMailId !== analysis.rootMailId || !preview.id) {
        throw new Error('预览来源与当前邮件不匹配，未打开确认页面');
      }
      openCustomerPreview(preview.id);
      toast.success('客户创建预览已生成，请核对并明确确认；尚未创建客户');
    } catch (reason) {
      setError(toErrorMessage(reason, '客户预览生成失败，未创建客户'));
    } finally { setCreatingPreview(false); }
  }
  async function confirm() {
    if (!analysis || !confirmAction || !reviewed) return;
    setSaving(true); setError('');
    try {
      let current = analysis;
      if (changed(confirmAction, current)) {
        const updated = await saveEdits(confirmAction, current); if (!updated) return; current = updated;
      }
      const endpoint = confirmAction === 'reply' ? 'save-reply-draft' : confirmAction === 'status' ? 'apply-customer-status' : 'save-followup';
      const response = await apiPost<{ analysis: AgentMailThreadAnalysis }>(`/agent/mail-analyses/${current.id}/${endpoint}`, { expectedVersion: current.version, idempotencyKey: newKey() });
      hydrate(response.analysis); await onRecordsChanged();
      toast.success(confirmAction === 'reply' ? '回复草稿已保存，未发送' : confirmAction === 'status' ? '客户状态已更新' : '跟进记录已保存');
      setConfirmAction(null); setReviewed(false);
    } catch (reason) { setError(toErrorMessage(reason, '保存失败')); }
    finally { setSaving(false); }
  }

  if (loading) return <div className="flex flex-1 items-center justify-center gap-2 p-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在分析邮件会话…</div>;
  if (!analysis) return <div className="p-4"><Alert variant="destructive"><AlertTitle>无法加载分析</AlertTitle><AlertDescription>{error || '分析不存在或无权访问'}</AlertDescription></Alert></div>;
  const blocked = analysis.safety.marketingBlocked;
  const replyLocked = blocked || analysis.replyStatus === 'saved';
  const statusLocked = analysis.customerStatusUpdate === 'updated';
  const followUpLocked = analysis.followUpStatus === 'saved';

  return <div className="min-h-0 flex-1 overflow-y-auto p-4">
    <KnowledgeReviewPanel review={analysis.knowledgeReview} freshness={analysis.knowledgeFreshness}/>
    <div className="space-y-4">
      {blocked ? <Alert variant="destructive" className="border-2">
        <AlertOctagon className="h-4 w-4" aria-hidden /><AlertTitle>{safetyLabels[analysis.safety.classification]} · 已停止营销建议</AlertTitle>
        <AlertDescription>{analysis.safety.reason} 回复草稿已禁用，不会提供或保存营销发送内容。仍可在确认后记录客户状态与沟通结果。</AlertDescription>
      </Alert> : <Alert className="border-emerald-500/30 bg-emerald-500/5"><ShieldAlert className="h-4 w-4 text-emerald-600" aria-hidden /><AlertTitle>请核对后保存</AlertTitle><AlertDescription>回复会先存为草稿。更新客户状态和保存跟进记录，都需要你分别确认。</AlertDescription></Alert>}
      {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}

      <section className="rounded-lg border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">会话摘要</h3><div className="flex gap-2"><Badge>{intentLabels[analysis.intent.category] ?? analysis.intent.label}</Badge></div></div>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{analysis.summary}</p><Evidence ids={analysis.intent.evidenceMessageIds} analysis={analysis} />
      </section>

      <section className="rounded-lg border p-4">
        <h3 className="font-semibold">需求提取</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{[
          ['产品', analysis.extracted.products.map((item) => item.value).join('、'), analysis.extracted.products.flatMap((item) => item.evidenceMessageIds)],
          ['数量', analysis.extracted.quantity.value, analysis.extracted.quantity.evidenceMessageIds],
          ['价格', analysis.extracted.price.value, analysis.extracted.price.evidenceMessageIds],
          ['交期', analysis.extracted.delivery.value, analysis.extracted.delivery.evidenceMessageIds],
        ].map(([label, value, ids]) => <div key={label as string} className="rounded-md bg-muted/50 p-3"><p className="text-xs font-medium text-muted-foreground">{label as string}</p><p className="mt-1 text-sm">{(value as string) || '未明确'}</p><Evidence ids={ids as string[]} analysis={analysis} /></div>)}</div>
        <div className="mt-3"><p className="text-xs font-medium text-muted-foreground">待回答问题</p>{analysis.extracted.questions.length ? <ul className="mt-2 space-y-2">{analysis.extracted.questions.map((item, index) => <li key={`${item.text}-${index}`} className="rounded-md bg-muted/50 p-3 text-sm">{item.text}<Evidence ids={item.evidenceMessageIds} analysis={analysis} /></li>)}</ul> : <p className="mt-1 text-sm">未提取到明确问题</p>}</div>
      </section>

      <section className="rounded-lg border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="flex items-center gap-2 font-semibold"><Calculator className="h-4 w-4" aria-hidden />报价核对</h3><p className="mt-1 text-xs text-muted-foreground">用产品目录价和该客户最近报价单做确定性核对；只作为内部检查，不会自动写进回复。</p></div>
          <Button type="button" variant="outline" size="sm" onClick={() => void runQuoteCheck()} disabled={!analysis.customerId || checkingQuote}>{checkingQuote ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}开始核对</Button>
        </div>
        {!analysis.customerId && <p className="mt-3 text-xs text-muted-foreground">这封邮件尚未关联客户，暂时无法匹配客户历史报价。</p>}
        {quoteCheck && <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2"><Badge variant={quoteCheck.summary.blockers ? 'destructive' : quoteCheck.summary.warnings ? 'warning' : 'developed'}>{quoteCheck.summary.message}</Badge><span className="text-xs text-muted-foreground">一致 {quoteCheck.summary.matched} · 待确认 {quoteCheck.summary.warnings} · 风险 {quoteCheck.summary.blockers}</span></div>
          <div className="space-y-2">{quoteCheck.items.map((item, index) => {
            const tone = quoteStatusLabels[item.status] ?? { label: item.status, tone: 'secondary' as const };
            return <div key={`${item.requestedName}-${index}`} className="rounded-md border bg-muted/20 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{item.requestedName}{item.requestedQuantity ? ` · ${item.requestedQuantity}` : ''}</span><Badge variant={tone.tone}>{tone.label}</Badge></div>
              {item.product && <p className="mt-1 text-xs text-muted-foreground">匹配 {item.product.sku} · {item.product.name}</p>}
              <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">{item.tier && <div className="rounded bg-card p-2"><span className="text-muted-foreground">目录价：</span>{item.tier.currency} {item.tier.unitPrice}（{item.tier.minQuantity}{item.tier.maxQuantity ? `–${item.tier.maxQuantity}` : '+'} 件）{item.tier.moq ? ` · MOQ ${item.tier.moq}` : ''}{item.tier.leadTime ? ` · ${item.tier.leadTime}` : ''}</div>}{item.quoted && <div className="rounded bg-card p-2"><span className="text-muted-foreground">最近报价：</span>{item.quoted.quotationNo} · {item.quoted.currency} {item.quoted.unitPrice}（{item.quoted.quantity} 件）</div>}</div>
              {item.messages.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">{item.messages.map((message) => <li key={message}>{message}</li>)}</ul>}
            </div>;
          })}</div>
          <p className="text-[11px] text-muted-foreground">核对时间 {formatDateTime(quoteCheck.checkedAt)}。报价前仍需确认币种、贸易条款、有效期和定制工艺。</p>
        </div>}
      </section>

      {Boolean(analysis.productSources?.length)&&<section className="border-y py-3"><h3 className="text-sm font-medium">回复采用的产品知识</h3>{analysis.productSources!.map(k=><p key={k.sourceId} className="mt-2 text-xs text-muted-foreground">{k.title} · v{k.version} · {k.source}</p>)}</section>}
      <section className={`rounded-lg border p-4 ${blocked ? 'border-destructive/40 bg-destructive/5' : ''}`}>
        <div className="flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-semibold"><MessageSquareReply className="h-4 w-4" aria-hidden />审批 1 · 英文回复草稿</h3>{analysis.replyStatus === 'saved' && <Badge variant="developed"><CheckCircle2 className="h-3 w-3" aria-hidden />已保存</Badge>}</div>
        {blocked ? <p className="mt-3 text-sm font-medium text-destructive">这个客户已经明确表示不要再推销：系统不会为他生成或保存回复草稿。</p> : <div className="mt-3 space-y-3"><div className="space-y-1.5"><Label htmlFor="mail-agent-subject">主题</Label><Input id="mail-agent-subject" value={subject} onChange={(event) => setSubject(event.target.value)} disabled={replyLocked || saving} /></div><div className="space-y-1.5"><Label htmlFor="mail-agent-body">英文正文</Label><Textarea id="mail-agent-body" value={bodyText} onChange={(event) => setBodyText(event.target.value)} disabled={replyLocked || saving} rows={9} /></div></div>}
        {!replyLocked && <div className="mt-3 flex justify-end gap-2"><Button variant="outline" onClick={() => void saveEdits('reply')} disabled={!changed('reply', analysis) || saving}><Save className="h-4 w-4" />保存编辑</Button><Button onClick={() => { setReviewed(false); setConfirmAction('reply'); }} disabled={!analysis.customerId || !subject.trim() || !bodyText.trim() || saving}><Mail className="h-4 w-4" />确认保存草稿</Button></div>}
      </section>

      <section className="rounded-lg border p-4">
        <div className="flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-semibold"><UserRoundCog className="h-4 w-4" aria-hidden />审批 2 · 系统客户状态建议</h3>{statusLocked && <Badge variant="developed"><CheckCircle2 className="h-3 w-3" aria-hidden />已更新</Badge>}</div>
        <div className="mt-3 space-y-3"><div className="space-y-1.5"><Label htmlFor="mail-agent-customer-status">系统建议状态</Label><Select value={customerStatus} disabled><SelectTrigger id="mail-agent-customer-status"><SelectValue /></SelectTrigger><SelectContent>{CUSTOMER_STATUS_OPTIONS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select><p className="text-[11px] text-muted-foreground">状态由系统根据客户来信和业务操作自动判断，不能手动选择。</p></div><div className="space-y-1.5"><Label htmlFor="mail-agent-status-reason">建议理由</Label><Textarea id="mail-agent-status-reason" rows={3} value={statusReason} onChange={(event) => setStatusReason(event.target.value)} disabled={statusLocked || saving} /></div></div>
        {!statusLocked && <div className="mt-3 flex justify-end gap-2"><Button onClick={() => { setReviewed(false); setConfirmAction('status'); }} disabled={!analysis.customerId || !statusReason.trim() || saving}><UserRoundCog className="h-4 w-4" />确认应用系统状态</Button></div>}
      </section>

      <section className="rounded-lg border p-4">
        <div className="flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-semibold"><FileCheck2 className="h-4 w-4" aria-hidden />审批 3 · 跟进记录建议</h3>{followUpLocked && <Badge variant="developed"><CheckCircle2 className="h-3 w-3" aria-hidden />已保存</Badge>}</div>
        {blocked && <p className="mt-2 text-xs font-medium text-destructive">受保护信号只允许记录沟通结果，不允许安排未来营销跟进。</p>}
        <div className="mt-2 rounded-md bg-muted/50 p-3 text-sm"><p className="text-xs font-medium text-muted-foreground">建议理由</p><p className="mt-1 whitespace-pre-wrap">{analysis.followUpSuggestion.reason || '暂无建议理由'}</p><p className="mt-2 text-xs font-medium text-muted-foreground">来源邮件</p><Evidence ids={analysis.followUpSuggestion.evidenceMessageIds ?? []} analysis={analysis} /></div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="mail-agent-followup-method">跟进方式</Label><Select value={method} onValueChange={(value) => setMethod(value as FollowUpMethod)} disabled={followUpLocked || saving}><SelectTrigger id="mail-agent-followup-method"><SelectValue /></SelectTrigger><SelectContent>{FOLLOW_UP_METHOD_OPTIONS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label htmlFor="mail-agent-followup-result">沟通结果</Label><Select value={result} onValueChange={(value) => setResult(value as FollowUpResult)} disabled={followUpLocked || saving}><SelectTrigger id="mail-agent-followup-result"><SelectValue /></SelectTrigger><SelectContent>{FOLLOW_UP_RESULT_OPTIONS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5 sm:col-span-2"><Label htmlFor="mail-agent-followup-content">记录内容</Label><Textarea id="mail-agent-followup-content" rows={4} value={followUpContent} onChange={(event) => setFollowUpContent(event.target.value)} disabled={followUpLocked || saving} /></div><div className="space-y-1.5 sm:col-span-2"><Label htmlFor="mail-agent-followup-time">下次跟进时间（可选）</Label><Input id="mail-agent-followup-time" type="datetime-local" value={blocked ? '' : nextFollowUpAt} onChange={(event) => setNextFollowUpAt(event.target.value)} disabled={blocked || followUpLocked || saving} /></div></div>
        {!followUpLocked && <div className="mt-3 flex justify-end gap-2"><Button variant="outline" onClick={() => void saveEdits('followup')} disabled={!changed('followup', analysis) || saving}><Save className="h-4 w-4" />保存编辑</Button><Button onClick={() => { setReviewed(false); setConfirmAction('followup'); }} disabled={!analysis.customerId || !followUpContent.trim() || saving}><FileCheck2 className="h-4 w-4" />确认保存记录</Button></div>}
      </section>

      {!analysis.customerId && <div className="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-amber-800 dark:text-amber-200"><p>这封邮件还没关联客户。先选好客户，才能保存回复草稿、改状态或记跟进。</p>{analysis.rootDirection === 'inbound' && isAdmin && <div className="space-y-2"><p>管理员可基于这封入站邮件生成客户创建预览。提取内容及查重结果需要人工核对；生成预览不会创建客户或发送邮件。</p><Button type="button" variant="outline" onClick={() => void createCustomerPreview()} disabled={creatingPreview || saving}>{creatingPreview ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}生成客户创建预览</Button></div>}</div>}
      <Button type="button" variant="ghost" className="w-full" onClick={clearAnalysis}>返回对话</Button>
    </div>

    <AlertDialog open={confirmAction !== null} onOpenChange={(open) => { if (!open) { setConfirmAction(null); setReviewed(false); } }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{confirmAction === 'reply' ? '确认保存回复草稿？' : confirmAction === 'status' ? '确认更新客户状态？' : '确认保存跟进记录？'}</AlertDialogTitle><AlertDialogDescription>{confirmAction === 'reply' ? '回复将保存到草稿箱，并保留原邮件会话。不会立即发送。' : confirmAction === 'status' ? `将客户状态更新为“${CUSTOMER_STATUS_OPTIONS.find((item) => item.value === customerStatus)?.label ?? customerStatus}”。` : blocked ? '只记录退订、退信、拒绝或垃圾邮件结果，不会安排未来营销跟进。' : `将保存沟通结果${nextFollowUpAt ? `，并安排 ${formatDateTime(new Date(nextFollowUpAt))} 跟进` : ''}。`}</AlertDialogDescription></AlertDialogHeader>
        <label className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm"><Checkbox checked={reviewed} onCheckedChange={(value) => setReviewed(value === true)} /><span>我已核对以上可编辑内容，确认保存本次选择的内容。</span></label>
        <p className="text-xs text-muted-foreground">操作会记录审批人、时间与结果；确认后仅保存草稿，不会自动发送。</p>
        <AlertDialogFooter><AlertDialogCancel disabled={saving}>返回核对</AlertDialogCancel><AlertDialogAction disabled={!reviewed || saving} onClick={(event) => { event.preventDefault(); void confirm(); }}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}确认保存</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
