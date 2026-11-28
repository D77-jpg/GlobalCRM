import * as React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import type { RfqDto } from '@/types';

type Kind = 'quotation' | 'followup' | 'visit' | 'sequence' | 'memory' | 'memory_revoke';
type SequenceStep = { channel: 'email' | 'whatsapp' | 'alibaba' | 'phone'; day: number; when: 'always' | 'no_reply' };
type Memory = { id: string; field: string; value: string; version: number; sourceId: string; active: boolean; revoked?: boolean };
type Action = {
  id: string; input: { kind: Kind; customerId: string; sourceId: string; value?: string; dueAt?: string; visitedAt?: string; steps?: SequenceStep[] };
  sourceTitle: string; proposalDigest: string; businessKey: string; approvalStatus: 'pending' | 'approved' | 'rejected';
  approvedBy?: string; approvedAt?: string; resultId?: string; sourceSummary?: string;
};
type WorkItem = { id: string; title: string; status: string };

const kindLabel: Record<Kind, string> = { quotation: '报价草稿', followup: '内部跟进', visit: '拜访纪要', sequence: '多渠道跟进计划', memory: '买家偏好', memory_revoke: '撤回买家偏好' };
const memoryLabel: Record<string, string> = { material: '材质', packaging: '包装', communication: '沟通方式', payment_preference: '付款偏好' };
const channelLabel: Record<SequenceStep['channel'], string> = { email: '邮件', whatsapp: 'WhatsApp', alibaba: '阿里', phone: '电话' };

export function ControlledActions({ customerId, canApprove, canPropose }: { customerId?: string; canApprove: boolean; canPropose: boolean }) {
  const [actions, setActions] = React.useState<Action[]>([]);
  const [rfqs, setRfqs] = React.useState<RfqDto[]>([]);
  const [items, setItems] = React.useState<WorkItem[]>([]);
  const [memories, setMemories] = React.useState<Memory[]>([]);
  const [kind, setKind] = React.useState<Kind>('quotation');
  const [sourceId, setSourceId] = React.useState('');
  const [dueAt, setDueAt] = React.useState('');
  const [field, setField] = React.useState('material');
  const [value, setValue] = React.useState('');
  const [steps, setSteps] = React.useState<SequenceStep[]>([
    { channel: 'email', day: 0, when: 'always' }, { channel: 'whatsapp', day: 3, when: 'no_reply' },
  ]);
  const [busy, setBusy] = React.useState('');
  const [error, setError] = React.useState('');

  const load = React.useCallback(async (signal?: AbortSignal) => {
    const query = { signal };
    const pending = await apiGet<Action[]>('/agent/controlled-actions', query);
    if (!signal?.aborted) setActions(pending);
    if (!customerId) return;
    const [quotes, tasks, preferences] = await Promise.all([
      apiGet<RfqDto[]>(`/workbench/rfqs?customerId=${customerId}`, query),
      apiGet<WorkItem[]>(`/workbench/items?customerId=${customerId}`, query),
      apiGet<Memory[]>(`/agent/customer-memory/${customerId}`, query),
    ]);
    if (!signal?.aborted) { setRfqs(quotes); setItems(tasks); setMemories(preferences); }
  }, [customerId]);

  React.useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(reason => { if (!controller.signal.aborted) setError(toErrorMessage(reason, '读取审核建议失败')); });
    return () => controller.abort();
  }, [load]);

  const currentMemory = memories.find(row => row.field === field);
  const sources = kind === 'quotation' ? rfqs.filter(row => !row.quotationId) : items.filter(item => !['memory', 'visit'].includes(kind) || item.status === 'resolved');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customerId || busy) return;
    setBusy('submit'); setError('');
    try {
      const id = kind === 'memory_revoke' ? currentMemory?.id : sourceId;
      if (!id) throw new Error('请选择来源');
      const base = { kind, sourceId: id, customerId, requestKey: crypto.randomUUID() };
      const payload = kind === 'followup' ? { ...base, dueAt: new Date(dueAt).toISOString() }
        : kind === 'visit' ? { ...base, visitedAt: new Date(dueAt).toISOString() }
        : kind === 'sequence' ? { ...base, steps }
        : kind === 'memory' ? { ...base, field, value: value.trim(), expectedVersion: currentMemory?.version ?? 0 }
        : kind === 'memory_revoke' ? { ...base, field, expectedVersion: currentMemory?.version } : base;
      await apiPost('/agent/controlled-actions', payload);
      setValue(''); setSourceId('');
      await load();
    } catch (reason) { setError(toErrorMessage(reason, '提交建议失败')); }
    finally { setBusy(''); }
  }

  async function decide(action: Action, decision: 'approve' | 'reject') {
    if (busy) return;
    setBusy(action.id); setError('');
    try {
      await apiPost(`/agent/controlled-actions/${action.id}/decision`, { decision, proposalDigest: action.proposalDigest });
      await load();
    } catch (reason) { setError(toErrorMessage(reason, '审核失败')); }
    finally { setBusy(''); }
  }

  return <section className="mt-4 space-y-3 rounded-md border border-border p-3">
    <h3 className="text-sm font-semibold">业务建议审核</h3>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {customerId && canPropose && <form onSubmit={event => void submit(event)} className="space-y-2">
      <Select value={kind} onValueChange={next => { setKind(next as Kind); setSourceId(''); setDueAt(''); }}>
        <SelectTrigger aria-label="建议类型"><SelectValue /></SelectTrigger>
        <SelectContent>{Object.entries(kindLabel).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent>
      </Select>
      {kind !== 'memory_revoke' && <Select value={sourceId} onValueChange={setSourceId}>
        <SelectTrigger aria-label="建议依据"><SelectValue placeholder={sources.length ? '选择现有依据' : '暂无可用依据'} /></SelectTrigger>
        <SelectContent>{sources.map(item => <SelectItem key={item.id} value={item.id}>{item.title}</SelectItem>)}</SelectContent>
      </Select>}
      {(kind === 'followup' || kind === 'visit') && <Label className="block">{kind === 'visit' ? '实际拜访时间' : '跟进时间'}<Input type="datetime-local" required value={dueAt} onChange={event => setDueAt(event.target.value)} /></Label>}
      {kind === 'sequence' && <div className="space-y-1">
        {steps.map((step, index) => <div key={index} className="grid grid-cols-[4.5rem_1fr_1fr] gap-1">
          <Input type="number" aria-label={`第 ${index + 1} 步天数`} min={0} max={90} value={step.day} required
            onChange={event => setSteps(current => current.map((row, position) => position === index ? { ...row, day: Number(event.target.value) } : row))} />
          <Select value={step.channel} onValueChange={channel => setSteps(current => current.map((row, position) => position === index ? { ...row, channel: channel as SequenceStep['channel'] } : row))}>
            <SelectTrigger aria-label={`第 ${index + 1} 步渠道`}><SelectValue /></SelectTrigger><SelectContent>
              {Object.entries(channelLabel).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={step.when} onValueChange={when => setSteps(current => current.map((row, position) => position === index ? { ...row, when: when as SequenceStep['when'] } : row))}>
            <SelectTrigger aria-label={`第 ${index + 1} 步条件`}><SelectValue /></SelectTrigger><SelectContent>
              <SelectItem value="always">人工核对</SelectItem><SelectItem value="no_reply">买家未回复</SelectItem>
            </SelectContent>
          </Select>
        </div>)}
        {steps.length < 6 && <Button type="button" size="sm" variant="outline" onClick={() => setSteps(current => [...current, { channel: 'phone', when: 'no_reply', day: Math.min(90, current.at(-1)!.day + 3) }])}>添加步骤</Button>}
      </div>}
      {(kind === 'memory' || kind === 'memory_revoke') && <Select value={field} onValueChange={setField}>
        <SelectTrigger aria-label="买家偏好字段"><SelectValue /></SelectTrigger>
        <SelectContent>{Object.entries(memoryLabel).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent>
      </Select>}
      {kind === 'memory' && <Label className="block">已核对条目的原文<Input maxLength={300} required value={value} onChange={event => setValue(event.target.value)} /></Label>}
      {currentMemory && (kind === 'memory' || kind === 'memory_revoke') && <p className="break-words text-xs text-muted-foreground">v{currentMemory.version} · {currentMemory.value}</p>}
      <Button size="sm" type="submit" loading={busy === 'submit'} disabled={kind === 'memory_revoke' ? !currentMemory || currentMemory.revoked : !sourceId}>提交审核</Button>
    </form>}
    <ul className="divide-y divide-border">
      {actions.map(action => <li key={action.id} className="space-y-1 py-2 text-xs">
        <p className="font-medium">{kindLabel[action.input.kind]} · {action.sourceTitle}</p>
        {action.input.value && <p className="break-words">{action.input.value}</p>}
        {(action.input.dueAt || action.input.visitedAt) && <p>{formatDateTime(action.input.dueAt || action.input.visitedAt!)}</p>}
        {action.sourceSummary && <p className="whitespace-pre-wrap break-words">{action.sourceSummary}</p>}
        {action.input.steps && <ul>{action.input.steps.map(step => <li key={step.day}>第 {step.day} 天 · {channelLabel[step.channel]} · {step.when === 'no_reply' ? '买家未回复' : '人工核对'}</li>)}</ul>}
        <p className="text-muted-foreground">{action.approvalStatus === 'pending' ? '待主管审核' : action.approvalStatus === 'approved' ? '已批准' : '已拒绝'}{action.approvedAt ? ` · ${formatDateTime(action.approvedAt)}` : ''}</p>
        {action.resultId && action.input.kind === 'quotation' && <Link to="/quotations" className="text-primary underline">查看报价工作台</Link>}
        {canApprove && action.approvalStatus === 'pending' && <div className="flex gap-2">
          <Button type="button" size="sm" loading={busy === action.id} onClick={() => void decide(action, 'approve')}>确认执行</Button>
          <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void decide(action, 'reject')}>拒绝</Button>
        </div>}
      </li>)}
    </ul>
  </section>;
}
