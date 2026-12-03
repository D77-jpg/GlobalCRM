import * as React from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Columns2,
  Copy,
  Eye,
  Languages,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useWorkspacePage } from '@/components/workspace/workspace-context';
import { apiPost, toErrorMessage } from '@/lib/api';
import { aiStageLabel, postAiEvents, type AiStage } from '@/lib/ai-events';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuthStore } from '@/store/auth.store';
import { useProjectStore } from '@/store/project.store';
import type { GuardCheckItem, LearnedCandidate, MultiChannelDraftResult, ReplyScoreResult } from '@/types';
import type { BilingualParagraph, MailTranslationResult } from './bilingual-mail-body';

export interface MailCopilotPaneProps {
  mode?: 'mail' | 'multichannel';
  channel?: 'email' | 'whatsapp' | 'alibaba' | 'trademanager' | 'instagram' | 'web' | 'chat';
  applyLabel?: string;
  customerId?: string;
  contactName?: string;
  recipientEmail?: string;
  subject?: string;
  inboundText?: string;
  threadText?: string;
  sourceMailId?: string;
  onApplyReply?: (draft: { subject: string; content: string; zh?: string }) => void;
  onDirectSend?: (draft: { subject: string; content: string; zh?: string; saveAsDraft?: boolean }) => Promise<void>;
  onClose?: () => void;
}

const TONE_OPTIONS = [
  { id: 'concise', label: '更简洁' },
  { id: 'professional', label: '专业商务' },
  { id: 'friendly', label: '更友好' },
  { id: 'formal', label: '更正式' },
] as const;

const SCENARIO_OPTIONS = [
  { id: 'auto', label: '自动判断' },
  { id: 'inquiry', label: '询盘报价' },
  { id: 'followup', label: '常规跟进' },
  { id: 'sample_artwork', label: '样品工艺' },
  { id: 'order_logistics', label: '大货物流' },
  { id: 'complaint', label: '售后客诉' },
  { id: 'acknowledgement', label: '简短确认' },
] as const;

const QUICK_SELECTION_NOTES = [
  '更简洁自然一点',
  '语气更委婉礼貌',
  '删掉这段内容',
  '明确说明需先确认细节后再报正式价',
] as const;

type ReplyScenario = (typeof SCENARIO_OPTIONS)[number]['id'];
type DraftKey = 'B' | 'A' | 'K';

interface TextSelectionState {
  start: number;
  end: number;
  text: string;
}

export function MailCopilotPane(props: MailCopilotPaneProps): React.JSX.Element {
  const actorId = useAuthStore((state) => state.user?.id);
  const projectId = useProjectStore((state) => state.activeProject?.id);
  return (
    <CopilotEditor
      key={JSON.stringify([actorId, projectId, props.mode, props.customerId, props.sourceMailId])}
      {...props}
    />
  );
}

function CopilotEditor({
  mode = 'mail',
  channel: fixedChannel,
  applyLabel = '填入发件框',
  customerId,
  contactName,
  recipientEmail,
  subject: initialSubject = '',
  inboundText: initialInbound = '',
  threadText = '',
  sourceMailId,
  onApplyReply,
  onDirectSend,
  onClose,
}: MailCopilotPaneProps): React.JSX.Element {
  const workspace = useWorkspacePage();
  const focused = !workspace || (workspace.focused && workspace.visible);
  const reviewRevision = React.useRef(0);
  const translateRevision = React.useRef(0);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const zhScrollRef = React.useRef<HTMLDivElement | null>(null);
  const scrollLockRef = React.useRef<'en' | 'zh' | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const syncBilingualScroll = React.useCallback((source: 'en' | 'zh') => {
    if (scrollLockRef.current && scrollLockRef.current !== source) return;
    const fromEl = source === 'en' ? textareaRef.current : zhScrollRef.current;
    const toEl = source === 'en' ? zhScrollRef.current : textareaRef.current;
    if (!fromEl || !toEl) return;
    const maxFrom = fromEl.scrollHeight - fromEl.clientHeight;
    const maxTo = toEl.scrollHeight - toEl.clientHeight;
    if (maxFrom <= 0 || maxTo <= 0) return;
    scrollLockRef.current = source;
    const ratio = fromEl.scrollTop / maxFrom;
    toEl.scrollTop = Math.round(ratio * maxTo);
    window.requestAnimationFrame(() => {
      if (scrollLockRef.current === source) scrollLockRef.current = null;
    });
  }, []);

  const [channel, setChannel] = React.useState<'email' | 'whatsapp' | 'alibaba' | 'trademanager' | 'instagram'>('email');
  const activeChannel = fixedChannel ?? (mode === 'mail' ? 'email' : channel);
  const [scenario, setScenario] = React.useState<ReplyScenario>('auto');
  const [pasteSubject, setPasteSubject] = React.useState(initialSubject);
  const [pasteText, setPasteText] = React.useState(initialInbound);
  const [instruction, setInstruction] = React.useState('');
  const [attachments, setAttachments] = React.useState<{ name: string; status: 'read' | 'partial' | 'binary' | 'unread'; text?: string; note?: string }[]>([]);

  const [loading, setLoading] = React.useState(false);
  const [streamStage, setStreamStage] = React.useState<AiStage>('retrieving');
  const [streamText, setStreamText] = React.useState('');
  const activeStream = React.useRef<AbortController | null>(null);

  const [rewriting, setRewriting] = React.useState(false);
  const [applying, setApplying] = React.useState(false);
  const [directAction, setDirectAction] = React.useState<'send' | 'draft' | null>(null);
  const [learning, setLearning] = React.useState(false);
  const [viewMode, setViewMode] = React.useState<'edit' | 'preview'>('edit');

  const [result, setResult] = React.useState<MultiChannelDraftResult | null>(null);
  const [activeVersion, setActiveVersion] = React.useState<DraftKey>('B');
  const [editedSubject, setEditedSubject] = React.useState('');
  const [editedBody, setEditedBody] = React.useState('');

  // Live bilingual preview (zero-token MT + paragraph cache)
  const [zhTranslation, setZhTranslation] = React.useState<MailTranslationResult | null>(null);
  const [translating, setTranslating] = React.useState(false);

  // Silent background guardrails (only surfaces fatal redlines or compact human-verify points)
  const [liveScore, setLiveScore] = React.useState<ReplyScoreResult | null>(null);
  const [learned, setLearned] = React.useState<LearnedCandidate[]>([]);
  const [showAllConfirmPoints, setShowAllConfirmPoints] = React.useState(false);

  // Selection-based targeted partial AI rewrite ("划词批注修改")
  const [selection, setSelection] = React.useState<TextSelectionState | null>(null);
  const [selectionNote, setSelectionNote] = React.useState('');
  const [rewritingSelection, setRewritingSelection] = React.useState(false);
  const [lastPartialChange, setLastPartialChange] = React.useState<string>('');

  const effectiveInbound = mode === 'mail' ? initialInbound : pasteText;
  const effectiveSubject = mode === 'mail' ? initialSubject : pasteSubject;

  const translateDraftNow = React.useCallback(async (subj: string, body: string) => {
    const clean = body.trim();
    if (!clean) {
      setZhTranslation(null);
      return;
    }
    const rev = ++translateRevision.current;
    setTranslating(true);
    try {
      const tr = await apiPost<MailTranslationResult>('/workbench/translate-bilingual', {
        subject: subj.trim().slice(0, 450) || undefined,
        body: clean.slice(0, 14000),
      });
      if (rev === translateRevision.current) {
        setZhTranslation(tr);
      }
    } catch {
      // Keep previous preview if transient error
    } finally {
      if (rev === translateRevision.current) {
        setTranslating(false);
      }
    }
  }, []);

  React.useEffect(() => {
    if (mode === 'mail') {
      setPasteSubject(initialSubject);
      setPasteText(initialInbound);
      reviewRevision.current++;
      translateRevision.current++;
      setResult(null);
      setZhTranslation(null);
      setLiveScore(null);
      setLearned([]);
      setSelection(null);
      setLastPartialChange('');
    }
  }, [mode, initialSubject, initialInbound, sourceMailId]);

  React.useEffect(() => () => { activeStream.current?.abort(); }, [customerId, mode, sourceMailId, initialInbound]);

  const switchVersion = React.useCallback((key: DraftKey, res: MultiChannelDraftResult | null = result) => {
    if (!res) return;
    reviewRevision.current++;
    setActiveVersion(key);
    const chosen = res.drafts[key];
    setEditedSubject(chosen.subject);
    setEditedBody(chosen.body);
    setLiveScore(chosen.score);
    setSelection(null);
    setLastPartialChange('');
    void translateDraftNow(chosen.subject, chosen.body);
  }, [result, translateDraftNow]);

  // Alt+1 / Alt+2 / Alt+3 quick switch
  React.useEffect(() => {
    if (!result || !focused) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === '1') { e.preventDefault(); switchVersion('B', result); }
      else if (e.key === '2') { e.preventDefault(); switchVersion('A', result); }
      else if (e.key === '3') { e.preventDefault(); switchVersion('K', result); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [result, switchVersion, focused]);

  // Debounced auto-refresh of Chinese reference translation after manual edits
  const manualEditTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleBilingualRefresh = React.useCallback((nextSubj: string, nextBody: string) => {
    if (manualEditTimer.current) clearTimeout(manualEditTimer.current);
    manualEditTimer.current = setTimeout(() => {
      void translateDraftNow(nextSubj, nextBody);
    }, 1100);
  }, [translateDraftNow]);
  React.useEffect(() => () => {
    if (manualEditTimer.current) clearTimeout(manualEditTimer.current);
  }, []);

  const generateDrafts = async () => {
    if (activeStream.current) return;
    const body = effectiveInbound.trim();
    if (!body) {
      toast.error('请先选择一封邮件或粘贴买家来信内容');
      return;
    }
    setLoading(true);
    setStreamStage('retrieving');
    setStreamText('');
    setSelection(null);
    setLastPartialChange('');
    const controller = new AbortController();
    activeStream.current = controller;
    try {
      const res = await postAiEvents<MultiChannelDraftResult>('/workbench/draft-inquiry', {
        customerId,
        channel: activeChannel,
        scenario,
        subject: effectiveSubject.slice(0, 450),
        inboundText: body.slice(0, 30000),
        threadText: mode === 'mail' && threadText ? threadText.slice(-30000) : undefined,
        contactName: contactName?.slice(0, 180),
        inboundAttachments: attachments.length > 0 ? attachments : undefined,
        instruction: instruction.trim().slice(0, 950) || undefined,
      }, (update) => {
        if (update.type === 'stage') setStreamStage(update.stage);
        else setStreamText(update.text);
      }, controller.signal);
      controller.signal.throwIfAborted();
      setResult(res);
      switchVersion(res.duelWinner, res);
      toast.success(res.usedAi ? '草稿已生成，右侧已同步中文对照' : '已按公司对外口径生成标准草稿');
    } catch (e) {
      if (!controller.signal.aborted) toast.error(toErrorMessage(e, '起草失败'));
    } finally {
      activeStream.current = null;
      setStreamText('');
      setLoading(false);
    }
  };

  const rewriteTone = async (tone: 'concise' | 'professional' | 'friendly' | 'formal') => {
    if (!editedBody.trim()) return;
    const revision = ++reviewRevision.current;
    setRewriting(true);
    setSelection(null);
    try {
      const res = await apiPost<{ body: string; zh: string; score: ReplyScoreResult }>('/workbench/rewrite', {
        subject: editedSubject.slice(0, 450),
        body: editedBody.slice(0, 28000),
        tone,
        instruction: instruction.trim().slice(0, 950) || undefined,
        customerId,
        inboundText: effectiveInbound.slice(0, 30000),
      });
      if (revision !== reviewRevision.current) return;
      setEditedBody(res.body);
      setLiveScore(res.score);
      setLastPartialChange('已按所选语气整体调整草稿');
      void translateDraftNow(editedSubject, res.body);
      toast.success('已完成语气调整');
    } catch (e) {
      toast.error(toErrorMessage(e, '语气改写失败'));
    } finally {
      setRewriting(false);
    }
  };

  const captureTextareaSelection = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (end > start) {
      const text = editedBody.slice(start, end);
      if (text.trim().length >= 2) {
        setSelection({ start, end, text });
      }
    }
  };

  const applySelectionRewrite = async (noteOverride?: string) => {
    if (!selection || !editedBody.trim()) return;
    const note = (noteOverride ?? selectionNote).trim();
    if (!note) {
      toast.error('请先输入你希望怎么修改选中这段话');
      return;
    }
    const revision = ++reviewRevision.current;
    setRewritingSelection(true);
    try {
      const res = await apiPost<{
        replacement: string;
        updatedBody: string;
        explanationZh: string;
        zh: string;
        paragraphs: BilingualParagraph[];
        score: ReplyScoreResult;
      }>('/workbench/rewrite-selection', {
        subject: editedSubject.slice(0, 450),
        body: editedBody.slice(0, 28000),
        selectedText: selection.text,
        selectionStart: selection.start,
        selectionEnd: selection.end,
        instruction: note.slice(0, 950),
        customerId,
        inboundText: effectiveInbound.slice(0, 30000),
      });
      if (revision !== reviewRevision.current) return;
      setEditedBody(res.updatedBody);
      setLiveScore(res.score);
      setSelection(null);
      setSelectionNote('');
      setLastPartialChange(res.explanationZh || '已按批注修改选中内容');
      if (res.paragraphs && res.paragraphs.length > 0) {
        setZhTranslation({ subject: zhTranslation?.subject, body: res.zh, paragraphs: res.paragraphs, provider: 'free' });
      } else {
        void translateDraftNow(editedSubject, res.updatedBody);
      }
      toast.success('已针对选中片段完成修改', { description: res.explanationZh });
    } catch (e) {
      toast.error(toErrorMessage(e, '局部改写失败'));
    } finally {
      setRewritingSelection(false);
    }
  };

  const runSilentGuardCheck = async (): Promise<boolean> => {
    let scoreToCheck = liveScore;
    if (!scoreToCheck) {
      const res = await apiPost<{ checks: GuardCheckItem[]; score: ReplyScoreResult }>('/workbench/guardrails/check', {
        customerId,
        subject: editedSubject,
        body: editedBody,
        scenario,
        inboundAttachments: attachments.length ? attachments : undefined,
        inboundText: effectiveInbound.slice(0, 30000),
        threadText: threadText.slice(-30000),
        contactName: contactName?.slice(0, 180),
        channel: activeChannel,
        threadSubject: effectiveSubject.slice(0, 450),
      });
      scoreToCheck = res.score;
      setLiveScore(res.score);
    }
    const fatal = (scoreToCheck?.checks ?? []).filter((c) => c.severity === 'bad');
    if (fatal.length > 0) {
      toast.error('发送前发现需修正的关键红线', {
        description: fatal.map((f) => f.message).join('；'),
      });
      return false;
    }
    return true;
  };

  const handleApplyWithSilentGuard = async () => {
    if (!onApplyReply || !editedBody.trim()) return;
    setApplying(true);
    try {
      if (!(await runSilentGuardCheck())) return;
      onApplyReply({
        subject: editedSubject,
        content: editedBody,
        zh: zhTranslation?.body || undefined,
      });
    } catch (e) {
      toast.error(toErrorMessage(e, '核验失败，请稍后重试'));
    } finally {
      setApplying(false);
    }
  };

  const handleDirectSendWithGuard = async (saveAsDraft: boolean) => {
    if (!onDirectSend || !editedBody.trim()) return;
    setDirectAction(saveAsDraft ? 'draft' : 'send');
    try {
      if (!saveAsDraft && !(await runSilentGuardCheck())) return;
      await onDirectSend({
        subject: editedSubject,
        content: editedBody,
        zh: zhTranslation?.body || undefined,
        saveAsDraft,
      });
    } catch (e) {
      toast.error(toErrorMessage(e, saveAsDraft ? '保存草稿失败' : '发送回复失败'));
    } finally {
      setDirectAction(null);
    }
  };

  const runLearnFromEdit = async () => {
    if (!result) return;
    const originalAi = result.drafts[activeVersion].body;
    if (originalAi.trim() === editedBody.trim()) {
      toast.info('当前草稿尚未修改，改完后再点即可沉淀团队习惯');
      return;
    }
    setLearning(true);
    try {
      const res = await apiPost<{ summaryZh: string; candidates: LearnedCandidate[]; adoptedCount: number }>(
        '/workbench/learn-from-edit',
        {
          inboundText: effectiveInbound.slice(0, 30000),
          aiDraft: originalAi.slice(0, 28000),
          finalSent: editedBody.slice(0, 28000),
          autoAdoptWritingRules: true,
        },
      );
      setLearned(res.candidates);
      toast.success(res.adoptedCount > 0 ? `已自动沉淀 ${res.adoptedCount} 条团队写作习惯` : res.summaryZh);
    } catch (e) {
      toast.error(toErrorMessage(e));
    } finally {
      setLearning(false);
    }
  };

  const handleAttachFiles = async (files: FileList | null) => {
    if (!files) return;
    const next: typeof attachments = [];
    for (const file of Array.from(files)) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (['txt', 'csv', 'md', 'json', 'eml', 'htm', 'html'].includes(ext)) {
        const text = (await file.text()).slice(0, 12000);
        next.push({ name: file.name, status: 'read', text, note: '文本已解析' });
      } else if (['png', 'jpg', 'jpeg', 'webp', 'pdf'].includes(ext)) {
        next.push({ name: file.name, status: 'binary', note: '图片/PDF 暂无法自动读取文字，请手动补充关键信息' });
      } else {
        next.push({ name: file.name, status: 'unread', note: '暂不支持自动解析该格式' });
      }
    }
    setAttachments((prev) => [...prev, ...next].slice(0, 10));
  };

  const copyBody = async () => {
    if (!editedBody.trim()) return;
    try {
      await navigator.clipboard.writeText(editedBody);
      toast.success('已复制英文回复正文');
    } catch {
      toast.error('复制失败，请手动选中复制');
    }
  };

  // Compact list of ONLY things the salesperson actually needs to double-check before sending
  const humanConfirmPoints = React.useMemo(() => {
    const items: { severity: 'bad' | 'warn'; text: string }[] = [];
    const seen = new Set<string>();
    const push = (severity: 'bad' | 'warn', raw: string) => {
      const text = raw.trim();
      if (!text || seen.has(text)) return;
      seen.add(text);
      items.push({ severity, text });
    };
    for (const ck of liveScore?.checks ?? []) {
      if (ck.severity === 'bad' || ck.severity === 'warn') {
        push(ck.severity, ck.message);
      }
    }
    for (const q of result?.analysis.openQuestions ?? []) {
      if (q.handling === 'CHECKING') {
        push('warn', `待确认：${q.zh || q.text}`);
      }
    }
    return items;
  }, [liveScore, result]);

  const fatalRedlines = humanConfirmPoints.filter((i) => i.severity === 'bad');
  const wordCount = editedBody.trim() ? editedBody.trim().split(/\s+/).filter(Boolean).length : 0;
  const zhParagraphs = React.useMemo(() => {
    if (!zhTranslation) return [];
    if (zhTranslation.paragraphs && zhTranslation.paragraphs.length > 0) return zhTranslation.paragraphs;
    return zhTranslation.body
      .split(/\n{2,}/)
      .map((z) => ({ src: '', zh: z.trim() }))
      .filter((p) => p.zh);
  }, [zhTranslation]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-card">
      {/* Compact Header Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/60 px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden />
            <span className="text-sm font-semibold text-foreground">
              {mode === 'mail' ? 'AI 回复工作台' : '多渠道询盘快贴工作台'}
            </span>
          </div>
          <div className="hidden h-4 w-px bg-border sm:block" />
          <div className="flex flex-wrap items-center gap-1">
            {SCENARIO_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScenario(opt.id)}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-[11px] transition-colors',
                  scenario === opt.id
                    ? 'border-primary bg-primary/10 font-medium text-primary'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" className="h-8 gap-1.5 text-xs" loading={loading} onClick={() => void generateDrafts()}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {result ? '重新起草' : 'AI 生成回复草稿'}
          </Button>
          {onClose ? (
            <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-xs text-muted-foreground" onClick={onClose}>
              <X className="h-3.5 w-3.5" aria-hidden />收起
            </Button>
          ) : null}
        </div>
      </div>

      {/* Main Scrollable Body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5 text-xs">
        {mode === 'multichannel' ? (
          <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Select value={channel} onValueChange={(v) => setChannel(v as typeof channel)}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="alibaba">Alibaba 询盘</SelectItem>
                  <SelectItem value="trademanager">TradeManager</SelectItem>
                  <SelectItem value="instagram">Instagram DM</SelectItem>
                  <SelectItem value="email">Email 邮件</SelectItem>
                </SelectContent>
              </Select>
              <Input
                value={pasteSubject}
                onChange={(e) => setPasteSubject(e.target.value)}
                placeholder="主题（选填）"
                className="h-8 text-xs sm:col-span-2"
              />
            </div>
            <Textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={4}
              placeholder="粘贴客户发来的 WhatsApp / 阿里 / 邮件原文…"
              className="text-xs"
            />
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => void handleAttachFiles(e.target.files)} />
              <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => fileRef.current?.click()}>
                <Upload className="mr-1 h-3 w-3" />添加客户附件
              </Button>
              {attachments.map((a, idx) => (
                <Badge key={idx} variant={a.status === 'read' ? 'outline' : 'warning'} className="text-[10px]">
                  {a.name}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}

        {/* Guidance + Version Switch + Preview Mode Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="补充指示（选填）：如“交期报 25 天，先不给单价，让客户补发 logo 文件”"
            className="h-8 min-w-[240px] flex-1 text-xs"
          />
          {result ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-lg border border-border bg-muted/30 p-0.5">
                {([['B', '完整版'], ['A', '简洁版'], ['K', '标准口径']] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => switchVersion(key)}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                      activeVersion === key
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                    {result.duelWinner === key ? ' · 推荐' : ''}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-lg border border-border bg-muted/30 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('edit')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                    viewMode === 'edit' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Columns2 className="h-3.5 w-3.5" aria-hidden />双语编辑
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                    viewMode === 'preview' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden />邮件预览
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Generating Progress */}
        {loading ? (
          <div className="space-y-1.5 rounded-xl border border-border bg-muted/20 p-3.5 text-xs" aria-busy="true">
            <p role="status" className="flex items-center gap-2 font-medium text-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden />
              {aiStageLabel[streamStage]}
            </p>
            {streamText ? <p className="whitespace-pre-wrap break-words text-muted-foreground">{streamText}</p> : null}
          </div>
        ) : null}

        {!result && !loading ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface/35 px-6 py-12 text-center">
            <Sparkles className="mb-2.5 h-7 w-7 text-primary/70" aria-hidden />
            <p className="text-sm font-semibold text-foreground">点击右上角「AI 生成回复草稿」</p>
            <p className="mt-1.5 max-w-md text-xs leading-6 text-muted-foreground">
              左侧直接编辑英文草稿、右侧实时显示中文对照；对草稿里任意一句不满意，用鼠标选中文字就能直接让 AI 针对性修改，发前还能一键预览收件人视角。
            </p>
          </div>
        ) : result ? (
          <>
            {/* Scam Warning (only if triggered) */}
            {result.scamSignals.length > 0 ? (
              <div className="rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5 text-destructive">
                <p className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5" />疑似低质/钓鱼风险提醒
                </p>
                <p className="mt-0.5 text-[11px]">{result.scamSignals.join('；')}</p>
              </div>
            ) : null}

            {/* SINGLE Compact Collapsible "发前提示" Pill (Collapsed by default for soft warnings to maximize editor height) */}
            {humanConfirmPoints.length > 0 ? (
              <div
                className={cn(
                  'rounded-lg border px-3 py-1.5',
                  fatalRedlines.length > 0
                    ? 'border-destructive/40 bg-destructive/5 text-destructive'
                    : 'border-amber-300/75 bg-amber-50/70 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAllConfirmPoints((v) => !v)}
                    className="flex flex-1 items-center gap-1.5 text-left text-[11.5px] font-semibold"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span>
                      {fatalRedlines.length > 0
                        ? `发送前请先修正（${fatalRedlines.length} 处红线）`
                        : `发前提醒（${humanConfirmPoints.length} 项软提示，不阻塞发送）`}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="shrink-0 text-[11px] underline underline-offset-2 opacity-80 hover:opacity-100"
                    onClick={() => setShowAllConfirmPoints((v) => !v)}
                  >
                    {showAllConfirmPoints || fatalRedlines.length > 0 ? '收起' : '展开查看'}
                  </button>
                </div>
                {showAllConfirmPoints || fatalRedlines.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 border-t border-current/10 pt-1.5 text-[11.5px] leading-5">
                    {humanConfirmPoints.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', item.severity === 'bad' ? 'bg-destructive' : 'bg-amber-600')} />
                        <span>{item.text}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {/* Tone Quick Adjust + Partial Change Toast */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">整体语气：</span>
                {TONE_OPTIONS.map((t) => (
                  <Button
                    key={t.id}
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-[11px]"
                    disabled={rewriting || rewritingSelection}
                    onClick={() => void rewriteTone(t.id)}
                  >
                    {t.label}
                  </Button>
                ))}
                {rewriting ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" /> : null}
              </div>
              {lastPartialChange ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <Check className="h-3 w-3" />{lastPartialChange}
                </span>
              ) : (
                <span className="text-[11px] text-muted-foreground">
                  提示：在左侧草稿中<strong>鼠标选中任意文字</strong>，可单独批注让 AI 只改那一段
                </span>
              )}
            </div>

            {viewMode === 'edit' ? (
              /* SIDE-BY-SIDE BILINGUAL EDITOR */
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {/* LEFT: Editable English Draft + Selection Rewrite Bar */}
                <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-background shadow-xs">
                  <div className="flex items-center justify-between border-b border-border bg-surface/70 px-3.5 py-2 text-[11px] font-semibold text-muted-foreground">
                    <span>英文回复草稿（可直接编辑 / 划词批注）</span>
                    <span className="tabular-nums">{wordCount} 词</span>
                  </div>
                  {editedSubject || activeChannel === 'email' ? (
                    <div className="border-b border-border/70 px-3.5 py-2">
                      <Input
                        value={editedSubject}
                        maxLength={500}
                        placeholder="邮件主题 Subject"
                        onChange={(e) => {
                          reviewRevision.current++;
                          setLiveScore(null);
                          setEditedSubject(e.target.value);
                          scheduleBilingualRefresh(e.target.value, editedBody);
                        }}
                        className="h-7 border-0 bg-transparent px-0 text-[13px] font-semibold shadow-none focus-visible:ring-0"
                      />
                    </div>
                  ) : null}
                  <Textarea
                    ref={textareaRef}
                    value={editedBody}
                    maxLength={30000}
                    onScroll={() => syncBilingualScroll('en')}
                    onMouseUp={captureTextareaSelection}
                    onKeyUp={captureTextareaSelection}
                    onChange={(e) => {
                      reviewRevision.current++;
                      setLiveScore(null);
                      setSelection(null);
                      setEditedBody(e.target.value);
                      scheduleBilingualRefresh(editedSubject, e.target.value);
                    }}
                    className="h-[46vh] min-h-[300px] lg:h-[calc(100dvh-21rem)] flex-1 resize-none overflow-y-auto rounded-none border-0 bg-transparent px-3.5 py-3 text-[13.5px] leading-7 shadow-none focus-visible:ring-0"
                  />

                  {/* Selection-Based Targeted AI Rewrite Bar */}
                  {selection ? (
                    <div className="space-y-2 border-t border-primary/25 bg-primary/[0.04] p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-primary">
                          <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" />
                          已选中片段（{selection.text.length} 字）：
                          <span className="max-w-[260px] truncate font-normal text-foreground/80">
                            “{selection.text.replace(/\s+/g, ' ')}”
                          </span>
                        </p>
                        <button
                          type="button"
                          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={() => setSelection(null)}
                          aria-label="取消选中"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {QUICK_SELECTION_NOTES.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            disabled={rewritingSelection}
                            onClick={() => void applySelectionRewrite(chip)}
                            className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-foreground/85 transition-colors hover:border-primary hover:text-primary"
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={selectionNote}
                          onChange={(e) => setSelectionNote(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              void applySelectionRewrite();
                            }
                          }}
                          placeholder="输入批注让 AI 只改这段（如：交期改成 25 天、删掉认证说明）"
                          className="h-8 flex-1 bg-background text-xs"
                        />
                        <Button
                          size="sm"
                          className="h-8 shrink-0 gap-1 text-xs"
                          loading={rewritingSelection}
                          onClick={() => void applySelectionRewrite()}
                        >
                          <Sparkles className="h-3 w-3" />AI 改这段
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* RIGHT: Real-time Chinese Reference Translation */}
                <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface/40 shadow-xs">
                  <div className="flex items-center justify-between border-b border-border bg-surface/70 px-3.5 py-2 text-[11px]">
                    <span className="flex items-center gap-1.5 font-semibold text-foreground">
                      <Languages className="h-3.5 w-3.5 text-primary" aria-hidden />
                      中文实时对照
                      {zhTranslation?.provider === 'free' || zhTranslation?.provider === 'cache' ? (
                        <span className="rounded-full border border-border bg-background px-1.5 py-0.2 text-[10px] font-normal text-muted-foreground">
                          0 Token
                        </span>
                      ) : null}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 gap-1 px-2 text-[11px]"
                      disabled={translating || !editedBody.trim()}
                      onClick={() => void translateDraftNow(editedSubject, editedBody)}
                    >
                      <RefreshCw className={cn('h-3 w-3', translating && 'animate-spin')} />
                      刷新对照
                    </Button>
                  </div>

                  {zhTranslation?.subject ? (
                    <div className="border-b border-border/70 bg-primary/[0.03] px-4 py-2 text-[13px] font-semibold text-primary">
                      主题：{zhTranslation.subject}
                    </div>
                  ) : null}

                  <div
                    ref={zhScrollRef}
                    onScroll={() => syncBilingualScroll('zh')}
                    className="h-[46vh] min-h-[300px] lg:h-[calc(100dvh-21rem)] flex-1 space-y-3 overflow-y-auto px-4 py-3.5 text-[13.5px] leading-7 text-foreground/90"
                  >
                    {translating && zhParagraphs.length === 0 ? (
                      <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        <span>正在同步生成中文对照…</span>
                      </div>
                    ) : zhParagraphs.length > 0 ? (
                      zhParagraphs.map((p, idx) => (
                        <p key={idx} className="whitespace-pre-wrap break-words">
                          {p.zh}
                        </p>
                      ))
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        左侧草稿生成或编辑后，这里会自动显示对应的中文参考译文。
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* EMAIL SEND PREVIEW MODE */
              <div className="mx-auto w-full max-w-3xl overflow-hidden rounded-xl border border-border bg-white text-stone-900 shadow-sm">
                <div className="border-b border-stone-200 bg-stone-50 px-5 py-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-stone-500">收件人视角预览</span>
                    <span className="rounded-full bg-stone-200/70 px-2 py-0.5 text-[10px] text-stone-600">
                      发出前最终排版效果
                    </span>
                  </div>
                  <div className="mt-2 space-y-1 text-[12.5px]">
                    {contactName || recipientEmail ? (
                      <p>
                        <span className="text-stone-500">收件人：</span>
                        <span className="font-medium text-stone-800">
                          {contactName ? `${contactName}${recipientEmail ? ` <${recipientEmail}>` : ''}` : recipientEmail}
                        </span>
                      </p>
                    ) : null}
                    <p>
                      <span className="text-stone-500">主题：</span>
                      <span className="font-semibold text-stone-900">{editedSubject || '（未填写主题）'}</span>
                    </p>
                  </div>
                </div>
                <div className="space-y-3.5 px-6 py-5 text-[14.5px] leading-7 text-stone-800">
                  {editedBody
                    .replace(/\r\n/g, '\n')
                    .split(/\n{2,}/)
                    .map((para, idx) => (
                      <p key={idx} className="whitespace-pre-wrap break-words">
                        {para}
                      </p>
                    ))}
                </div>
                {zhTranslation?.body ? (
                  <details className="border-t border-stone-200 bg-stone-50/80 px-6 py-3 text-xs text-stone-600">
                    <summary className="cursor-pointer font-medium text-stone-700">展开中文对照核对</summary>
                    <p className="mt-2 whitespace-pre-wrap leading-6">{zhTranslation.body}</p>
                  </details>
                ) : null}
              </div>
            )}

            {learned.length > 0 ? (
              <div className="rounded-xl border border-emerald-300/60 bg-emerald-50/40 p-3 dark:border-emerald-500/20 dark:bg-emerald-500/5">
                <p className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                  <BookOpen className="h-3.5 w-3.5" />已提取团队写作习惯（{learned.length} 条）
                </p>
                <ul className="mt-1 space-y-1 text-[11px]">
                  {learned.map((c, idx) => (
                    <li key={idx}>· {c.text}（{c.why}）</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      {/* Bottom Action Bar */}
      {result ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border bg-surface/60 px-3.5 py-2.5">
          <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => void copyBody()}>
            <Copy className="h-3.5 w-3.5" />复制英文
          </Button>
          <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" loading={learning} onClick={() => void runLearnFromEdit()}>
            <BookOpen className="h-3.5 w-3.5" />提炼经验
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {onDirectSend && onApplyReply ? (
              <Button
                size="sm"
                variant="ghost"
                className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground"
                loading={applying}
                disabled={!editedBody.trim() || directAction !== null}
                onClick={() => void handleApplyWithSilentGuard()}
              >
                加附件 / 抄送
              </Button>
            ) : null}
            {onDirectSend ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5 text-xs"
                  loading={directAction === 'draft'}
                  disabled={!editedBody.trim() || directAction !== null}
                  onClick={() => void handleDirectSendWithGuard(true)}
                >
                  存草稿
                </Button>
                <Button
                  size="sm"
                  className="h-8 gap-1.5 px-4 text-xs"
                  loading={directAction === 'send'}
                  disabled={!editedBody.trim() || fatalRedlines.length > 0 || directAction !== null}
                  title={fatalRedlines.length > 0 ? '请先修正上方提示的红线项' : undefined}
                  onClick={() => void handleDirectSendWithGuard(false)}
                >
                  <Send className="h-3.5 w-3.5" />发送回复
                </Button>
              </>
            ) : onApplyReply ? (
              <Button
                size="sm"
                className="h-8 gap-1.5 px-4 text-xs"
                loading={applying}
                disabled={!editedBody.trim() || fatalRedlines.length > 0}
                title={fatalRedlines.length > 0 ? '请先修正上方提示的红线项' : undefined}
                onClick={() => void handleApplyWithSilentGuard()}
              >
                <Send className="h-3.5 w-3.5" />{applyLabel}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
