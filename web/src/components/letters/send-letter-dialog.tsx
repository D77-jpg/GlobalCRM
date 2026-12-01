import {htmlToPlainText, formatDateTime} from '@/lib/format';
import {KnowledgeReviewPanel} from '@/components/agent/knowledge-review';
import { downloadFile } from '@/lib/download';
/**
 * 发送 / 审核开发信弹窗
 * ------------------------------------------------------------------
 * 两条入口共用一套表单：
 *  - 新写开发信：填写主题/正文 → 发送 → 落库 → 刷新历史
 *  - 审核草稿：左侧核对内容，右侧看依据，底部给出「审核通过并发送 / 不通过」
 *
 * 设计要点：
 *  - 正文支持 {{占位符}}，发送时由后端渲染（前端本地预览仅为辅助，最终以后端为准）
 *  - 「预览」页签实时渲染占位符，用户能看到客户真正会收到的内容
 *  - 收件人邮箱可改：客户档案没有邮箱时也能手动指定
 *  - 可选「发送后标记为已联系」，默认开启（与后端默认值一致）
 *  - 支持存草稿；重发时带出原模板
 *  - 草稿审核是业务员对自己草稿的自检，结论落在后端 letter.review（没有理由字段）：
 *    通过后内容指纹一致才允许发送，审核后再次改动正文会回到「需重新审核」，
 *    不通过只记录结论并把草稿移出待处理清单，可一键撤销或改为通过
 */
import * as React from 'react';
import { useWorkspaceDirty, useWorkspacePage } from '@/components/workspace/workspace-context';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleSlash,
  Columns2,
  Eye,
  FileText,
  Info,
  Languages,
  Loader2,
  Mail,
  Paperclip,
  PencilLine,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  User,
} from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label, FieldMessage } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CustomerStatusBadge } from '@/components/common/status-badge';
import { LetterEditor, type LetterEditorHandle } from './letter-editor';
import { PlaceholderBar } from './placeholder-bar';
import { sendLetterSchema, splitCopyRecipients, type SendLetterFormValues } from '@/lib/validators';
import { useI18n } from '@/i18n';
import { buildPlaceholderValues, findMissingPlaceholders, renderTemplate } from '@/lib/placeholder';
import { apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { createClientId, removeStorage } from '@/lib/utils';
import { useDebouncedValue } from '@/hooks/use-debounce';
import { useSaveShortcut } from '@/hooks/use-ui';
import { useLetterStore } from '@/store/letter.store';
import { useProjectStore } from '@/store/project.store';
import { useTemplateStore } from '@/store/template.store';
import { selectCompany, selectPlaceholderDefs, useMetaStore } from '@/store/meta.store';
import {
  MAIL_CHANNEL_LABEL,
  STORAGE_KEYS,
  TEMPLATE_CATEGORY_LABEL,
  appendSignatureHtml,
  defaultLetterTemplateForProject,
  letterSignatureForProject,
  withSignatureLogo,
} from '@/constants';
import { useAuthStore } from '@/store/auth.store';
import type { CurrentMailSender, Customer, CustomerAttachment, DevelopmentLetter, LetterReview, RenderedLetter, SendLetterResult } from '@/types';

export interface FlaggedExcerptItem {
  text: string;
  reason?: string;
  status?: string;
}

export interface SendLetterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 目标客户；为空时不允许发送 */
  customer: Customer | null;
  /** 重发场景：带出原信的主题与模板 */
  letter?: DevelopmentLetter | null;
  initialDraft?: { analysisId: string; subject: string; content: string; outreachStep?: number } | null;
  /** 需要业务员重点修改的句子列表（打开编辑框时自动定位到第一句，也可逐句跳转） */
  highlightExcerpts?: Array<string | FlaggedExcerptItem>;
  /** 发送 / 存草稿成功后回调，父级据此刷新历史列表与客户信息 */
  reply?: { id: string; subject: string; from: string; cc?: string[] };
  onSent?: (result: SendLetterResult) => void;
  /** 审核结论（通过 / 不通过 / 撤销）写入后回调，父级据此刷新待审核草稿列表 */
  onReviewed?: (letter: DevelopmentLetter) => void;
  /** 人工批量审核队列进度（业务员接手草稿队列时启用「通过并发送 → 下一封」） */
  queueProgress?: { index: number; total: number; hasNext: boolean; hasPrev: boolean };
  /** 通过并发送当前草稿后，自动切换到下一封待审核草稿 */
  onAdvanceNext?: () => void;
  /** 在待审核队列中切换上一封/下一封（Alt+[ / Alt+]） */
  onNavigateQueue?: (delta: -1 | 1) => void;
}

const LIVE_CLICHE_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\bi hope this (email|message) finds you well\b/i, label: '套话：hope this email finds you well' },
  { pattern: /\bjust (checking in|following up|touching base|circling back)\b/i, label: '空泛跟进套话' },
  { pattern: /\b(game[- ]?changer|synergy|seamless|revolutionary|delve into|elevate your brand)\b/i, label: 'AI 腔高频词' },
  { pattern: /\b(high quality|best price|one[- ]stop solution|trusted partner)\b/i, label: '空洞泛词（缺具体证据）' },
];

function analyzeLiveDraftStyle(plainBody: string, step?: number): {
  words: number;
  maxParagraphWords: number;
  questions: number;
  warnings: string[];
  wordTarget: string;
} {
  // 去掉签名行（Best regards / Regards 之后）以准确统计正文词数
  const bodyOnly = plainBody.split(/\n(?:best regards|kind regards|warm regards|regards|sincerely)[,\s]*\n/i)[0] ?? plainBody;
  const trimmed = bodyOnly.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const paragraphs = trimmed ? trimmed.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) : [];
  const maxParagraphWords = paragraphs.reduce((max, p) => Math.max(max, p.split(/\s+/).filter(Boolean).length), 0);
  const questions = (trimmed.match(/\?/g) ?? []).length;
  const warnings: string[] = [];
  const maxTarget = step === 3 ? 85 : step === 2 ? 105 : 125;
  const wordTarget = step === 3 ? '40–80 词' : step === 2 ? '55–100 词' : '80–120 词（资料少可更短）';
  if (words > maxTarget) warnings.push(`正文偏长（${words} 词，建议 ${wordTarget}）`);
  if (maxParagraphWords > 60) warnings.push(`单段过长（${maxParagraphWords} 词，建议 ≤55 词）`);
  if (questions > 2) warnings.push(`问句过多（${questions} 个，建议 1 个低门槛问题）`);
  for (const item of LIVE_CLICHE_PATTERNS) {
    if (item.pattern.test(trimmed)) warnings.push(item.label);
  }
  return { words, maxParagraphWords, questions, warnings, wordTarget };
}

/** 模板选择器的占位值（Radix Select 不接受空字符串；选中即回填表单，不持久化选中态） */
const TEMPLATE_PICK_NONE = '__none__';

/** 弹窗顶部：收件人与本次发件人并排，省掉单独的发件状态条 */
function RecipientSenderCard({
  customer,
  recipientEmail,
  senderLoading,
  senderAddress,
  canSend,
  activeChannel,
  senderHint,
}: {
  customer: Customer;
  recipientEmail: string;
  senderLoading: boolean;
  senderAddress?: string;
  canSend: boolean;
  activeChannel: string;
  senderHint?: string;
}): React.JSX.Element {
  return (
    <section className="rounded-2xl border border-border/80 bg-card shadow-card">
      <div className="grid gap-3 p-3 sm:grid-cols-2 sm:gap-4">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
            aria-hidden
          >
            <User className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold">{customer.name}</span>
              <CustomerStatusBadge status={customer.status} />
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {[customer.title, customer.company || '未填写公司', customer.industry].filter(Boolean).join(' · ')}
            </p>
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs">
              <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate" title={recipientEmail}>
                {recipientEmail || '未填写收件邮箱'}
              </span>
            </p>
          </div>
        </div>

        <div className="min-w-0 sm:border-l sm:pl-4">
          <p className="text-xs text-muted-foreground">本次发件人</p>
          <p className="truncate text-sm font-medium" title={senderAddress}>
            {senderLoading ? '正在确认发件邮箱…' : senderAddress || '尚未配置个人发件邮箱'}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge variant={canSend ? 'developed' : 'destructive'}>
              <Send className="h-3 w-3" aria-hidden />
              {activeChannel === 'mock' ? '模拟发送' : canSend ? '可发送' : '不可发送'}
            </Badge>
            <span className="text-2xs text-muted-foreground">{MAIL_CHANNEL_LABEL[activeChannel] ?? activeChannel}</span>
          </p>
        </div>
      </div>

      {senderHint ? (
        <p className="flex items-start gap-1.5 border-t bg-amber-500/5 px-3 py-2 text-xs leading-5 text-amber-800 dark:text-amber-300">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {senderHint}
        </p>
      ) : null}
    </section>
  );
}

/** 审核状态的展示口径：未审核 / 已通过 / 需重新审核 / 已标记不通过（自检结论，不需要理由） */
interface ReviewStatusView {
  label: string;
  variant: 'pending' | 'developed' | 'failed' | 'outline';
  description: string;
}

function reviewStatusView(review: LetterReview | null, dirty: boolean): ReviewStatusView {
  if (review?.decision === 'rejected') {
    return { label: '已标记不通过', variant: 'failed', description: '草稿不会发送给客户，也已从待处理清单移出。想改用的话，点右下角主按钮重新给出结论；也可以撤销标记，回到待审核。' };
  }
  if (review?.decision === 'approved') {
    return dirty
      ? { label: '需重新审核', variant: 'outline', description: '通过后内容又被改动，旧审核已失效，请重新审核后发送。' }
      : { label: '已通过', variant: 'developed', description: `当前内容已通过审核（${formatDateTime(review.at)}），审核后又改动过会失效。` };
  }
  return { label: '待审核', variant: 'pending', description: '自己过一遍：收件人、正文里的交期和承诺没问题就通过并发送；觉得不能用就标记不通过。' };
}

/** 发送结果提示：草稿、定时、投递结果不确定、失败、模拟通道分别给出可操作文案 */
function notifyLetterResult(result: SendLetterResult, asDraft: boolean): void {
  if (asDraft) {
    toast.success('草稿已保存（未发送）', { description: result.message || '可在邮件记录中继续编辑或发送' });
  } else if (result.letter.needsReview) {
    toast.warning('请确认这封邮件是否已发出', {
      description: '发送期间发生中断，投递结果不确定；确认前系统不会重发，请先查看发件记录。',
    });
  } else if (result.letter.status === 'scheduled') {
    toast.success('定时发送已安排', {
      description: result.letter.scheduledAt
        ? `将于 ${formatDateTime(result.letter.scheduledAt)} 自动发出`
        : result.message,
    });
  } else if (['queued', 'sending', 'retrying'].includes(result.letter.status)) {
    toast.success('已加入发送队列，正在发出', { description: '可在邮件中心查看投递结果。' });
  } else if (!result.delivered) {
    toast.error('邮件未发出，记录已保存', {
      description: result.message || '请检查收件人邮箱或发件邮箱配置后再决定是否重发。',
    });
  } else if (result.channel === 'mock') {
    toast.info(result.message || '开发信已记录（模拟发送，未真实发出）', {
      description: `发送方式：${MAIL_CHANNEL_LABEL[result.channel] ?? result.channel}`,
    });
  } else {
    toast.success(result.message || '邮件已发送', { description: `收件人：${result.letter.recipientEmail}` });
  }
}

function copyFields(values: Pick<SendLetterFormValues, 'cc' | 'bcc'>) {
  return {
    cc: values.cc === undefined ? undefined : splitCopyRecipients(values.cc),
    bcc: values.bcc === undefined ? undefined : splitCopyRecipients(values.bcc),
  };
}

export function SendLetterDialog({
  open,
  onOpenChange,
  customer,
  letter = null,
  initialDraft = null,
  highlightExcerpts,
  reply,
  onSent,
  onReviewed,
  queueProgress,
  onAdvanceNext,
  onNavigateQueue,
}: SendLetterDialogProps): React.JSX.Element {
  const { t } = useI18n();
  const sendLetter = useLetterStore((state) => state.sendLetter);
  const resendLetter = useLetterStore((state) => state.resendLetter);
  const sending = useLetterStore((state) => state.sending);
  const workspace = useWorkspacePage();
  const shortcutActive = !workspace || workspace.focused && workspace.visible;

  const placeholderDefs = useMetaStore(selectPlaceholderDefs);
  const company = useMetaStore(selectCompany);
  const channel = useMetaStore((state) => state.mailChannel);

  const templateItems = useTemplateStore((state) => state.items);
  const fetchTemplates = useTemplateStore((state) => state.fetchList);

  const editorRef = React.useRef<LetterEditorHandle | null>(null);
  const bodyRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!open) return;
    removeStorage(STORAGE_KEYS.lastTemplate);
    // Reopen must start at the tab bar, not midway through the form.
    const frame = window.requestAnimationFrame(() => bodyRef.current?.scrollTo({ top: 0 }));
    return () => window.cancelAnimationFrame(frame);
  }, [open, letter?.id]);
  const [scheduledAt, setScheduledAt] = React.useState('');
  const [appliedTemplateId, setAppliedTemplateId] = React.useState<string | null>(null);
  const requestKey = React.useRef(createClientId());
  const submitLock = React.useRef(false);
  const [activeLetter, setActiveLetter] = React.useState<DevelopmentLetter | null>(letter);
  React.useEffect(() => { setActiveLetter(letter); }, [letter]);
  const [activeTab, setActiveTab] = React.useState<'edit' | 'preview' | 'bilingual' | 'compare'>('edit');
  const [replyPreview, setReplyPreview] = React.useState<{ key: string; html?: string; error?: string } | null>(null);
  const [regeneratingAngle, setRegeneratingAngle] = React.useState<string | null>(null);
  const [rewriteInstruction, setRewriteInstruction] = React.useState('');
  const [previousSnapshot, setPreviousSnapshot] = React.useState<{ subject: string; contentText: string } | null>(null);
  const [attachments, setAttachments] = React.useState<CustomerAttachment[]>([]);
  const [selectedAttachmentIds, setSelectedAttachmentIds] = React.useState<string[]>([]);
  const [translation, setTranslation] = React.useState<{ subject?: string; body: string } | null>(null);
  const [translationSource, setTranslationSource] = React.useState<string | null>(null);
  const [translating, setTranslating] = React.useState(false);
  const [translationError, setTranslationError] = React.useState<string | null>(null);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [senderStatus, setSenderStatus] = React.useState<CurrentMailSender | null>(null);
  const [senderLoading, setSenderLoading] = React.useState(false);
  const [senderError, setSenderError] = React.useState<string | null>(null);
  /** 草稿审核结论与「审核时的那份内容」，用于判断通过后又改过东西 */
  const [review, setReview] = React.useState<LetterReview | null>(null);
  const [reviewBaseline, setReviewBaseline] = React.useState<Pick<SendLetterFormValues, 'subject' | 'content' | 'recipientEmail' | 'cc' | 'bcc'> | null>(null);
  const [reviewStale, setReviewStale] = React.useState(false);
  const [reviewBusy, setReviewBusy] = React.useState(false);
  const reviewLock = React.useRef(false);
  /** 当前登录账号：固定结尾第一行取它的姓名（有个人发件邮箱时优先用邮箱显示名） */
  const authUser = useAuthStore((state) => state.user);
  const project = useProjectStore((state) => state.activeProject);
  const signature = React.useMemo(() => letterSignatureForProject(project), [project]);
  const defaultTemplate = React.useMemo(() => defaultLetterTemplateForProject(project), [project]);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<SendLetterFormValues>({
    resolver: zodResolver(sendLetterSchema),
    defaultValues: {
      subject: '',
      content: '',
      recipientEmail: '',
      markAsDeveloped: true,
      saveAsDraft: false,
    },
    mode: 'onBlur',
  });

  useWorkspaceDirty(open && (isDirty || isSubmitting));
  /* ---------------------------- 打开时初始化 ---------------------------- */

  // 只依赖 id：避免列表刷新导致 customer 对象引用变化时把用户正在写的内容重置掉
  const customerId = customer?.id;
  const letterId = activeLetter?.id;
  const quotationReply = Boolean(activeLetter?.quotationAttachment);
  const canEditCopies = Boolean(reply || activeLetter?.replyToMailId);

  React.useEffect(() => {
    if (!open) return;

    setActiveTab('edit');
    setServerError(null);
    setScheduledAt('');
    setAppliedTemplateId(null);
    setRewriteInstruction('');
    setSelectedAttachmentIds(activeLetter?.attachmentIds ?? []);
    requestKey.current = createClientId();

    const source = activeLetter
      ? { subject: activeLetter.subject, content: activeLetter.template || activeLetter.content }
      : initialDraft ?? defaultTemplate;

    // 固定结尾直接写进正文，审核时看到的就是客户会收到的完整内容（回复不预填，避免光标落在签名后）
    const signerName = authUser?.displayName || senderStatus?.account?.displayName || '';
    const values: SendLetterFormValues = {
      subject: reply ? (/^re:/i.test(reply.subject) ? reply.subject : 'Re: ' + reply.subject) : source.subject ?? '',
      content: reply ? initialDraft?.content ?? '' : quotationReply ? source.content ?? '' : appendSignatureHtml(source.content ?? '', signerName, signature),
      recipientEmail: reply?.from ?? activeLetter?.recipientEmail ?? customer?.email ?? '',
      ...(canEditCopies ? {
        cc: (reply?.cc ?? activeLetter?.cc ?? []).join(', '),
        bcc: (activeLetter?.bcc ?? []).join(', '),
      } : {}),
      // 只有「待开发」客户才需要推进状态，已联系及之后的客户默认关掉更贴合直觉
      markAsDeveloped: customer?.status === 'pending',
      saveAsDraft: false,
    };
    reset(values);

    // 审核结论跟着草稿走；基线取打开时的内容，之后一旦改动就视为「需重新审核」
    setReview(activeLetter?.review ?? null);
    setReviewStale(Boolean(activeLetter?.reviewStale));
    setReviewBaseline(activeLetter ? values : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅在「打开 / 客户 / 原信」变化时重建表单
  }, [open, customerId, letterId, initialDraft?.analysisId, reply?.id, reset, signature, defaultTemplate, quotationReply]);

  // 加载当前客户的可附加资料文件（最多选择 5 份随开发信发送）
  React.useEffect(() => {
    if (!open || !customerId || quotationReply) { setAttachments([]); return; }
    let active = true;
    void apiGet<CustomerAttachment[]>(`/customers/${customerId}/attachments`)
      .then((rows) => { if (active) setAttachments(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (active) setAttachments([]); });
    return () => { active = false; };
  }, [open, customerId, quotationReply]);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    setSenderLoading(true);
    setSenderError(null);
    void apiGet<CurrentMailSender>('/mail-accounts/current')
      .then((result) => { if (active) setSenderStatus(result); })
      .catch((error) => {
        if (!active) return;
        setSenderStatus(null);
        setSenderError(toErrorMessage(error, '无法确认当前发件邮箱'));
      })
      .finally(() => { if (active) setSenderLoading(false); });
    return () => { active = false; };
  }, [open]);

  // 打开时确保模板列表已加载（供「从模板导入」选择器使用；已加载则不重复请求）
  React.useEffect(() => {
    if (open && templateItems.length === 0) void fetchTemplates();
  }, [open, templateItems.length, fetchTemplates]);

  /* ---------------------------- 本地实时预览 ---------------------------- */

  const subject = watch('subject');
  const content = watch('content');
  const recipientEmail = watch('recipientEmail');
  const cc = watch('cc');
  const bcc = watch('bcc');
  const markAsDeveloped = watch('markAsDeveloped');
  // Attribution is explicit, never reconstructed from matching historical text.
  // Editing the imported copy or a later template update removes the candidate.
  const attributedTemplate = !letter && !reply && appliedTemplateId
    ? templateItems.find((item) => item.id === appliedTemplateId && item.subject === subject && item.content === content)
    : undefined;
  const activeChannel = senderStatus?.channel ?? channel;
  const canSend = senderStatus?.canSend ?? channel === 'mock';

  const placeholderValues = React.useMemo(() => buildPlaceholderValues(customer, company), [customer, company]);

  const debouncedContent = useDebouncedValue(content ?? '', 250);
  const debouncedSubject = useDebouncedValue(subject ?? '', 250);
  const replyPreviewKey = JSON.stringify([letterId, customerId, debouncedSubject, debouncedContent, recipientEmail]);
  const currentReplyPreview = replyPreview?.key === replyPreviewKey ? replyPreview : null;

  React.useEffect(() => {
    if (!open || !quotationReply || activeTab !== 'preview' || !customerId) return;
    let active = true;
    void apiPost<RenderedLetter>('/letters/preview', {
      customerId, subject: debouncedSubject, content: debouncedContent, recipientEmail, mailKind: 'inbound_reply',
    }).then(
      (rendered) => { if (active) setReplyPreview({ key: replyPreviewKey, html: rendered.html }); },
      (error: unknown) => { if (active) setReplyPreview({ key: replyPreviewKey, error: toErrorMessage(error, t('inbox.previewError')) }); },
    );
    return () => { active = false; };
  }, [open, quotationReply, activeTab, customerId, debouncedSubject, debouncedContent, recipientEmail, replyPreviewKey, t]);

  const preview = React.useMemo(
    () => ({
      subject: renderTemplate(debouncedSubject, placeholderValues, { escape: false }),
      // 预览里把结尾的 logo 补上（服务端落库/发送时会做同样的事）
      html: withSignatureLogo(renderTemplate(debouncedContent, placeholderValues, { escape: true }), signature),
    }),
    [debouncedSubject, debouncedContent, placeholderValues, signature],
  );

  const englishBody = React.useMemo(() => htmlToPlainText(preview.html), [preview.html]);
  const translationKey = `${preview.subject}\n\n${englishBody}`;
  React.useEffect(() => {
    if (activeTab !== 'bilingual' || !englishBody.trim()) return;
    if (translation && translationSource === translationKey) return;
    let cancelled = false;
    // 编辑时不要每个按键都打翻译接口，停顿一下再发请求。
    const timer = window.setTimeout(() => {
      setTranslating(true);
      setTranslationError(null);
      void apiPost<{ subject?: string; body: string }>('/agent/translate', { subject: preview.subject, body: englishBody })
        .then((result) => {
          if (cancelled) return;
          setTranslation(result);
          setTranslationSource(translationKey);
        })
        .catch((error) => {
          if (!cancelled) setTranslationError(toErrorMessage(error, '翻译失败，请稍后重试'));
        })
        .finally(() => { if (!cancelled) setTranslating(false); });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, englishBody, preview.subject, translationKey, translation, translationSource]);

  const missingPlaceholders = React.useMemo(
    () => findMissingPlaceholders(`${subject ?? ''}${content ?? ''}`, placeholderValues),
    [subject, content, placeholderValues],
  );

  const missingLabels = React.useMemo(
    () =>
      missingPlaceholders
        .map((key) => placeholderDefs.find((def) => def.key === key)?.label ?? key)
        .slice(0, 6),
    [missingPlaceholders, placeholderDefs],
  );

  /* ---------------------------- 提交 ---------------------------- */

  const isDraftReview = activeLetter?.status === 'draft';
  /** 审核通过后又被编辑（含未保存的本地改动），或服务端发现当前发件人渲染结果已不一致 */
  const reviewDirty = reviewStale || Boolean(reviewBaseline) && (
    (subject ?? '') !== reviewBaseline?.subject
    || (content ?? '') !== reviewBaseline?.content
    || (recipientEmail ?? '') !== reviewBaseline?.recipientEmail
    || cc !== reviewBaseline?.cc || bcc !== reviewBaseline?.bcc
  );
  const liveStyle = React.useMemo(
    () => analyzeLiveDraftStyle(englishBody, activeLetter?.outreachStep ?? initialDraft?.outreachStep),
    [englishBody, activeLetter?.outreachStep, initialDraft?.outreachStep],
  );
  const resolvedFlaggedExcerpts = React.useMemo<FlaggedExcerptItem[]>(() => {
    const manual = (highlightExcerpts ?? [])
      .map((item) => (typeof item === 'string' ? { text: item } : item))
      .filter((item) => Boolean(item.text?.trim()));
    if (manual.length > 0) return manual;
    const checks = activeLetter?.knowledgeReview?.factAudit?.checks ?? [];
    return checks
      .filter((c) => c.status !== 'supported' && c.status !== 'non_claim' && Boolean(c.text?.trim()))
      .slice(0, 5)
      .map((c) => ({
        text: c.text.trim(),
        reason: c.reason || (c.status === 'contradicted' ? '与公司资料不一致' : '缺少对应依据'),
        status: c.status,
      }));
  }, [highlightExcerpts, activeLetter?.knowledgeReview?.factAudit?.checks]);

  const locateExcerptInEditor = React.useCallback((excerpt: string) => {
    setActiveTab('edit');
    window.setTimeout(() => {
      const found = editorRef.current?.locateText(excerpt);
      if (!found) {
        toast.info('未在当前正文中找到该句，可能已经被修改或删除');
      }
    }, 80);
  }, []);

  React.useEffect(() => {
    if (!open || !highlightExcerpts?.length || resolvedFlaggedExcerpts.length === 0) return;
    const first = resolvedFlaggedExcerpts[0]?.text;
    if (!first) return;
    const timer = window.setTimeout(() => {
      editorRef.current?.locateText(first);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [open, highlightExcerpts, resolvedFlaggedExcerpts]);
  const compareBase = previousSnapshot ?? (activeLetter?.aiSnapshot ? {
    subject: activeLetter.aiSnapshot.subject,
    contentText: activeLetter.aiSnapshot.contentText,
  } : null);

  const handleRegenerateAngle = React.useCallback(async (angleCode?: string) => {
    if (!activeLetter?.id || regeneratingAngle) return;
    setRegeneratingAngle(angleCode || '__current__');
    setServerError(null);
    setPreviousSnapshot({ subject: subject || activeLetter.subject, contentText: englishBody || activeLetter.contentText });
    try {
      const created = await apiPost<{ letterId: string }>(`/agent/knowledge-drafts/${activeLetter.id}/regenerate`, {
        requestKey: createClientId(),
        ...(angleCode ? { angleCode } : {}),
        ...(rewriteInstruction.trim() ? { instruction: rewriteInstruction.trim() } : {}),
      });
      const fresh = await apiGet<DevelopmentLetter>(`/letters/${created.letterId}`);
      setActiveLetter(fresh);
      onReviewed?.(fresh);
      setActiveTab('compare');
      toast.success(angleCode ? '已按所选角度生成新稿' : '已重新生成草稿', {
        description: '可在「并排比稿」页签对比改动，再核对发送。',
      });
    } catch (error) {
      setServerError(toErrorMessage(error, '换角度重写失败，请稍后重试'));
    } finally {
      setRegeneratingAngle(null);
    }
  }, [activeLetter, englishBody, onReviewed, regeneratingAngle, rewriteInstruction, subject]);

  /** 真正落库 + 投递：草稿与新建共用，审核通过后的发送也走这里 */
  const dispatchLetter = React.useCallback(
    (values: SendLetterFormValues, asDraft: boolean): Promise<SendLetterResult> => {
      const scheduledIso = !asDraft && scheduledAt ? new Date(scheduledAt).toISOString() : undefined;
      const attachmentIds = selectedAttachmentIds.length ? selectedAttachmentIds : undefined;
      return activeLetter
        ? resendLetter(activeLetter.id, {
            saveAsDraft: asDraft,
            requestKey: requestKey.current,
            scheduledAt: scheduledIso,
            subject: values.subject,
            content: values.content,
            recipientEmail: values.recipientEmail,
            ...copyFields(values),
            markAsDeveloped: values.markAsDeveloped,
            attachmentIds,
            ...(activeLetter.quotationAttachment ? { quotation: {
              quotationId: activeLetter.quotationAttachment.quotationId, version: activeLetter.quotationAttachment.version,
            } } : {}),
          })
        : sendLetter({
            customerId: customer!.id,
            // 跟进草稿的 seed 里 analysisId 是空串，这里要收敛成 undefined，
            // 否则后端会当成「无效的 ID」直接 422。
            agentAnalysisId: initialDraft?.analysisId || undefined,
            outreachStep: initialDraft?.outreachStep,
            templateId: attributedTemplate && attributedTemplate.subject === values.subject && attributedTemplate.content === values.content
               ? attributedTemplate.id : undefined,
            requestKey: requestKey.current,
            scheduledAt: scheduledIso,
            replyToId: reply?.id,
            subject: values.subject,
            content: values.content,
            recipientEmail: values.recipientEmail,
            ...copyFields(values),
            markAsDeveloped: values.markAsDeveloped,
            saveAsDraft: asDraft,
            attachmentIds,
          });
    },
    [activeLetter, customer, initialDraft, reply, attributedTemplate, scheduledAt, selectedAttachmentIds, sendLetter, resendLetter],
  );

  const submit = React.useCallback(
    async (asDraft: boolean) => {
      if (!customer) {
        setServerError('缺少客户信息，无法发送开发信');
        return;
      }

      await handleSubmit(async (values) => {
        if (submitLock.current) return;
        submitLock.current = true;
        setServerError(null);
        try {
          if (!asDraft && !canSend) throw new Error(senderStatus?.reason || senderError || '当前发件邮箱尚未就绪');
          if (!asDraft && scheduledAt && new Date(scheduledAt).getTime() <= Date.now()) throw new Error('定时时间必须晚于当前时间');
          const result = await dispatchLetter(values, asDraft);

          if (asDraft) {
            // 内容落库后审核基线随之更新；后端会清掉失效的通过结论
            setReview(result.letter.review ?? null);
            setReviewStale(false);
            setReviewBaseline({ ...values, subject: result.letter.subject });
          }
          notifyLetterResult(result, asDraft);

          onSent?.(result);
          onOpenChange(false);
        } catch (error) {
          // store 已把后端错误转成中文提示，这里直接展示
          const message = toErrorMessage(error, asDraft ? '保存草稿失败' : '开发信发送失败');
          setServerError(message);
          // 服务端发现审核后渲染内容变化（常见于换了发件人签名）：切到可重新审核的状态。
          if (!asDraft && /审核后内容已变化|重新审核/.test(message)) setReviewStale(true);
        } finally { submitLock.current = false; }
      })();
    },
    [canSend, customer, dispatchLetter, scheduledAt, senderError, senderStatus?.reason, handleSubmit, onSent, onOpenChange],
  );

  /**
   * 撤销「不通过」标记：只清结论，不改内容，草稿回到待审核。
   * 单独抽出来是因为提示条上的「撤销」可能在弹窗关闭后才点，需要按草稿 id 操作而不是当前打开的那封。
   */
  const clearMark = React.useCallback(
    async (id: string) => {
      try {
        const updated = await apiPost<DevelopmentLetter>(`/letters/${id}/review`, { decision: 'clear' });
        setReview(null);
        setReviewStale(false);
        toast('已撤销标记', { description: '草稿回到待审核。' });
        onReviewed?.(updated);
      } catch (error) {
        toast.error('撤销标记失败', { description: toErrorMessage(error, '请稍后重试') });
      }
    },
    [onReviewed],
  );

  /**
   * 审核决策（业务员自检自己的草稿，不需要写理由）。
   * 通过：把当前编辑内容一并落库并记录指纹，随后立即发送（发件邮箱未就绪时只记录结论）。
   * 不通过：只记录结论，未保存的编辑不落库；草稿不会发送，也从待处理清单里消失。
   * 撤销：清掉结论，回到待审核。
   */
  const decide = React.useCallback(
    async (decision: 'approve' | 'reject' | 'clear', advanceNext = false) => {
      if (!activeLetter || !customer) return;
      if (reviewLock.current || submitLock.current) return;

      if (decision !== 'approve') {
        if (decision === 'clear') {
          await clearMark(activeLetter.id);
          return;
        }
        reviewLock.current = true;
        setReviewBusy(true);
        setServerError(null);
        try {
          const updated = await apiPost<DevelopmentLetter>(`/letters/${activeLetter.id}/review`, { decision: 'reject' });
          setReview(updated.review ?? null);
          onReviewed?.(updated);
          const markedId = activeLetter.id;
          toast.success('已标记为不通过', {
            description: '这封草稿不会发送给客户，也不再出现在待处理清单里。',
            action: { label: '撤销标记', onClick: () => void clearMark(markedId) },
          });
          if (advanceNext && queueProgress?.hasNext && onAdvanceNext) onAdvanceNext();
          else onOpenChange(false);
        } catch (error) {
          setServerError(toErrorMessage(error, '提交审核结论失败'));
        } finally {
          reviewLock.current = false;
          setReviewBusy(false);
        }
        return;
      }

      await handleSubmit(async (values) => {
        if (reviewLock.current) return;
        reviewLock.current = true;
        setReviewBusy(true);
        setServerError(null);
        try {
          const updated = await apiPost<DevelopmentLetter>(`/letters/${activeLetter.id}/review`, {
            decision: 'approve',
            subject: values.subject,
            content: values.content,
            recipientEmail: values.recipientEmail,
            ...copyFields(values),
            ...(activeLetter.quotationAttachment ? { quotation: {
              quotationId: activeLetter.quotationAttachment.quotationId, version: activeLetter.quotationAttachment.version,
            } } : {}),
          });
          setReview(updated.review ?? null);
          setReviewStale(false);
          setReviewBaseline(values);
          onReviewed?.(updated);

          if (!canSend) {
            toast.success('已审核通过，草稿尚未发送', {
              description: `${senderStatus?.reason || senderError || '个人发件邮箱未就绪'}。邮箱配置好后，打开该草稿点「审核通过并发送」即可。`,
            });
            if (advanceNext && queueProgress?.hasNext && onAdvanceNext) onAdvanceNext();
            else onOpenChange(false);
            return;
          }
          if (scheduledAt && new Date(scheduledAt).getTime() <= Date.now()) throw new Error('定时时间必须晚于当前时间');

          const result = await dispatchLetter(values, false);
          notifyLetterResult(result, false);
          onSent?.(result);
          if (advanceNext && queueProgress?.hasNext && onAdvanceNext) onAdvanceNext();
          else onOpenChange(false);
        } catch (error) {
          setServerError(`草稿修改与确认已保存，但发送未完成：${toErrorMessage(error, '请稍后重试发送')}`);
        } finally {
          reviewLock.current = false;
          setReviewBusy(false);
        }
      })();
    },
    [activeLetter, canSend, clearMark, customer, dispatchLetter, handleSubmit, onAdvanceNext, onOpenChange, onReviewed, onSent, queueProgress?.hasNext, scheduledAt, senderError, senderStatus?.reason],
  );

  /** 已通过且内容没再改动：主按钮就是发送；其余情况主按钮负责「给出通过结论（并发送）」 */
  const reviewApprovedClean = review?.decision === 'approved' && !reviewDirty;
  const needsApprove = isDraftReview && !reviewApprovedClean;
  /** 人工批准也解决不了的硬拦截：直接显示不可发送，避免「已通过但永远发不出去」 */
  const sendBlocker = isDraftReview ? activeLetter?.sendBlocker : undefined;

  /** 主按钮：草稿先审核再发送，其他场景直接发送 */
  const primaryAction = React.useCallback((advanceNext = false) => {
    if (sendBlocker) return;
    if (needsApprove) return decide('approve', advanceNext);
    return submit(false);
  }, [decide, needsApprove, sendBlocker, submit]);

  const primaryLabel = isDraftReview
    ? sendBlocker
      ? '不可发送'
      : needsApprove
        ? (!canSend ? '审核通过' : '审核通过并发送')
        : scheduledAt
          ? '发送定时任务'
          : '发送开发信'
    : scheduledAt
      ? '保存定时任务'
      : reply
        ? '发送回复'
        : letter && letter.status === 'cancelled'
          ? '发送开发信'
          : letter && letter.status !== 'draft'
            ? '重新发送'
            : '发送开发信';

  const primaryDisabled = Boolean(sendBlocker) || sending || reviewBusy || senderLoading || !customer || (!canSend && !needsApprove);
  const primaryTitle = sendBlocker
    ? sendBlocker
    : !canSend
      ? needsApprove
        ? senderStatus?.reason || senderError || '发件邮箱未就绪，本次只记录审核结论'
        : `${senderStatus?.reason || senderError || '发件邮箱未就绪'}；配好邮箱后回到这封草稿点发送即可`
      : undefined;

  const statusView = sendBlocker
    ? { label: '不可发送', variant: 'failed' as const, description: `这封草稿不能发送：${sendBlocker}请按最新依据重新生成后再审核。` }
    : reviewStatusView(review, reviewDirty);

  // Ctrl/Cmd + S = 存草稿；Ctrl/Cmd + Enter = 发送
  useSaveShortcut(() => {
    if (open && !sending) void submit(true);
  }, open && !sending);

  React.useEffect(() => {
    if (!open || !shortcutActive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        void primaryAction(Boolean(event.shiftKey && queueProgress?.hasNext));
      } else if (event.altKey && event.key === '[' && queueProgress?.hasPrev && onNavigateQueue) {
        event.preventDefault();
        onNavigateQueue(-1);
      } else if (event.altKey && event.key === ']' && queueProgress?.hasNext && onNavigateQueue) {
        event.preventDefault();
        onNavigateQueue(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, shortcutActive, onNavigateQueue, primaryAction, queueProgress?.hasNext, queueProgress?.hasPrev]);

  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      if (sending || reviewBusy) return;
      onOpenChange(next);
    },
    [sending, reviewBusy, onOpenChange],
  );

  const insertPlaceholder = React.useCallback(
    (token: string) => {
      editorRef.current?.insertAtCursor(token);
      setActiveTab('edit');
    },
    [],
  );

  // 选择模板：把模板的主题与正文一键带入表单（复用同一套编辑器与占位符，不改发送逻辑）
  const handleApplyTemplate = React.useCallback(
    (id: string) => {
      if (id === TEMPLATE_PICK_NONE) return;
      const template = templateItems.find((item) => item.id === id);
      if (!template) return;
      setValue('subject', reply ? (/^re:/i.test(reply.subject) ? reply.subject : 'Re: ' + reply.subject) : template.subject ?? '', { shouldValidate: true, shouldDirty: true });
      setValue('content', reply || quotationReply ? (template.content ?? '') : appendSignatureHtml(template.content ?? '', authUser?.displayName || senderStatus?.account?.displayName || '', signature), { shouldValidate: true, shouldDirty: true });
      setAppliedTemplateId(reply || letter ? null : template.id);
      setActiveTab('edit');
      toast.success('已导入模板', { description: template.name });
    },
    [templateItems, setValue, reply, letter, senderStatus?.account?.displayName, authUser?.displayName, signature, quotationReply],
  );

  const contentLength = (content ?? '').replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim().length;
  const preflight = [
    { ok: Boolean(recipientEmail.trim()), label: '收件人邮箱', detail: recipientEmail.trim() ? recipientEmail.trim() : '请填写收件地址' },
    { ok: Boolean((subject ?? '').trim() && contentLength > 0), label: '主题与正文', detail: (subject ?? '').trim() && contentLength > 0 ? '内容已填写' : '主题或正文为空' },
    { ok: canSend, label: '发件邮箱', detail: senderLoading ? '正在检查…' : canSend ? '已就绪' : senderStatus?.reason || '尚未配置可用发件邮箱' },
    { ok: missingLabels.length === 0, label: '客户占位符', detail: missingLabels.length ? `${missingLabels.length} 个占位符没有对应资料` : '全部可替换' },
    { ok: true, label: '发送时间', detail: scheduledAt ? formatDateTime(scheduledAt) : isDraftReview ? '审核通过后立即发送' : '立即发送' },
  ];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-w-6xl"
        // 审核时是"读信 + 看检查项"，别一进来就把光标塞进收件人输入框
        onOpenAutoFocus={(event) => {
          if (isDraftReview) event.preventDefault();
        }}
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <DialogTitle className="flex items-center gap-2">
              {isDraftReview ? <ShieldCheck className="h-4 w-4 text-primary" aria-hidden /> : <Send className="h-4 w-4 text-primary" aria-hidden />}
              {reply
                ? '回复客户邮件'
                : isDraftReview
                  ? '查看并修改草稿'
                  : activeLetter?.status === 'cancelled'
                    ? '重新编辑并发送开发信'
                    : activeLetter
                      ? '重新发送开发信'
                      : '发送开发信'}
              {activeLetter?.outreachStep ? <Badge variant="outline">第 {activeLetter.outreachStep} 封</Badge> : null}
            </DialogTitle>
            {queueProgress && queueProgress.total > 1 && onNavigateQueue ? (
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <Button type="button" variant="outline" size="sm" className="h-7 px-2" disabled={!queueProgress.hasPrev || sending || reviewBusy} onClick={() => onNavigateQueue(-1)} title="上一封（Alt+[）">
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
                </Button>
                <span className="px-1.5 tabular-nums">{queueProgress.index + 1} / {queueProgress.total}</span>
                <Button type="button" variant="outline" size="sm" className="h-7 px-2" disabled={!queueProgress.hasNext || sending || reviewBusy} onClick={() => onNavigateQueue(1)} title="下一封（Alt+]）">
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </div>
            ) : null}
          </div>
          <DialogDescription>
            {isDraftReview
              ? '左侧直接修改正文内容，右侧可查看参考依据与提醒；改完可先存草稿，确认无误后再发出。'
              : activeLetter?.status === 'cancelled'
                ? '原邮件已取消、尚未发出，可直接修改后重新发送。'
                : activeLetter
                  ? '已带出原信内容，可修改后再次发送；会新增一条发送记录。'
                  : '正文中的 {{占位符}} 会在发送时自动替换为该客户的真实信息。'}
          </DialogDescription>
        </DialogHeader>

        <DialogBody ref={bodyRef} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
          {/* ---------------- 左栏：核对要发给客户的内容 ---------------- */}
          <div className="min-w-0 space-y-4">
            {activeLetter?.quotationAttachment && <div className="flex flex-wrap items-center gap-2 rounded-md border p-3">
              <Button type="button" variant="outline" className="min-h-11" onClick={() => {
                const quote = activeLetter.quotationAttachment!;
                void downloadFile('/letters/' + activeLetter.id + '/quotation', quote.quotationNo + '.pdf')
                  .catch(reason => toast.error(toErrorMessage(reason)));
              }}>{t('inbox.previewQuote', { number: activeLetter.quotationAttachment.quotationNo })}</Button>
            </div>}
            {customer ? (
              <RecipientSenderCard
                customer={customer}
                recipientEmail={recipientEmail || customer.email || ''}
                senderLoading={senderLoading}
                senderAddress={senderStatus?.senderAddress}
                canSend={canSend}
                activeChannel={activeChannel}
                senderHint={!senderLoading && (!canSend || senderError)
                  ? `${senderStatus?.reason || senderError || '个人发件邮箱尚未就绪'}。仍可存草稿并给出审核结论，发送前请联系管理员配置并验证邮箱。`
                  : undefined}
              />
            ) : null}

            {serverError ? (
              <Alert variant="destructive">
                <TriangleAlert aria-hidden />
                <AlertTitle>操作未完成</AlertTitle>
                <AlertDescription>{serverError}</AlertDescription>
              </Alert>
            ) : null}

            {activeChannel === 'mock' ? (
              <Alert variant="warning">
                <Info aria-hidden />
                <AlertDescription>
                  当前为{MAIL_CHANNEL_LABEL.mock}模式：开发信会完整保存到该客户的记录中，但不会真正投递邮件。
                </AlertDescription>
              </Alert>
            ) : null}

            {/* ---------------- 邮件内容：编辑 / 预览 / 中英对照 ---------------- */}
            <section className="min-w-0 rounded-lg border border-border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <FileText className="h-4 w-4 text-muted-foreground" aria-hidden />
                  邮件内容
                </h3>
                <div className="flex items-center gap-2">
                  {isDraftReview ? <Badge variant="muted">未发送草稿</Badge> : null}
                  <span className="text-2xs tabular-nums text-muted-foreground">
                    {contentLength > 0 ? `${contentLength.toLocaleString('zh-CN')} 字` : '尚未填写正文'}
                  </span>
                </div>
              </div>
              <div className="space-y-4 p-3">
                {templateItems.length > 0 ? (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md border border-dashed bg-muted/20 px-3 py-2">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="text-xs text-muted-foreground">从模板导入</span>
                  <Select value={TEMPLATE_PICK_NONE} onValueChange={handleApplyTemplate}>
                    <SelectTrigger className="h-7 w-auto min-w-[9rem] max-w-full text-xs" aria-label="选择模板">
                      <SelectValue placeholder="选择模板…">选择模板…</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {templateItems.map((template) => (
                        <SelectItem key={template.id} value={template.id} className="text-xs">
                          <span className="mr-1.5 text-2xs text-muted-foreground">
                            [{TEMPLATE_CATEGORY_LABEL[template.category] ?? template.category}]
                          </span>
                          {template.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="text-2xs text-muted-foreground">选中后会覆盖当前主题与正文</span>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Label htmlFor="letter-recipient" invalid={Boolean(errors.recipientEmail)}>
                    收件人邮箱
                  </Label>
                  <Input
                    id="letter-recipient"
                    type="email"
                    className="mt-1.5"
                    placeholder="name@company.com"
                    autoComplete="off"
                    invalid={Boolean(errors.recipientEmail)}
                    {...register('recipientEmail')}
                    readOnly={canEditCopies || quotationReply}
                  />
                  <FieldMessage
                    error={errors.recipientEmail?.message}
                    hint={quotationReply ? t('inbox.quotationRecipient')
                      : canEditCopies ? '回复地址取原邮件发件人'
                        : customer?.email ? '默认取客户档案邮箱，可临时修改' : '该客户未填写邮箱，请手动输入收件地址'}
                  />
                </div>
                {canEditCopies && (['cc', 'bcc'] as const).map(field => (
                  <div key={field}>
                    <Label htmlFor={`letter-${field}`} invalid={Boolean(errors[field])}>{t(field === 'cc' ? 'mail.copy' : 'mail.blindCopy')}</Label>
                    <Input id={`letter-${field}`} className="mt-1.5" autoComplete="off" invalid={Boolean(errors[field])} {...register(field)} />
                    <FieldMessage error={errors[field]?.message} hint={t('mail.copyHint')} />
                  </div>
                ))}

                <div className="sm:col-span-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <Label htmlFor="letter-subject" invalid={Boolean(errors.subject)}>
                      邮件主题
                    </Label>
                    <span className="text-2xs tabular-nums text-muted-foreground">{(subject ?? '').length} / 300</span>
                  </div>
                  <Input
                    id="letter-subject"
                    className="mt-1.5"
                    placeholder="例如：{{company}} packaging — samples from {{moq}}"
                    autoComplete="off"
                    invalid={Boolean(errors.subject)}
                    {...register('subject')}
                    readOnly={!!reply}
                  />
                  <FieldMessage error={errors.subject?.message} hint={reply ? '回复主题沿用原邮件会话，不能修改' : '主题同样支持占位符'} />
                </div>
              </div>

                <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as 'edit' | 'preview' | 'bilingual' | 'compare')}>
                  <TabsList className="h-9 justify-start gap-1 bg-muted/60">
                    <TabsTrigger value="edit">
                      <PencilLine className="h-3.5 w-3.5" aria-hidden />
                      编辑
                    </TabsTrigger>
                    <TabsTrigger value="preview">
                      <Eye className="h-3.5 w-3.5" aria-hidden />
                      预览
                    </TabsTrigger>
                    <TabsTrigger value="bilingual">
                      <Languages className="h-3.5 w-3.5" aria-hidden />
                      中英对照
                    </TabsTrigger>
                    {compareBase ? (
                      <TabsTrigger value="compare">
                        <Columns2 className="h-3.5 w-3.5" aria-hidden />
                        并排比稿
                      </TabsTrigger>
                    ) : null}
                  </TabsList>
                  <TabsContent value="edit" className="space-y-4 pt-1">
                    {resolvedFlaggedExcerpts.length > 0 ? (
                      <div className="space-y-1.5 rounded-md border border-amber-300/80 bg-amber-50/70 p-2.5 text-xs dark:border-amber-400/30 dark:bg-amber-400/10">
                        <p className="font-medium text-amber-900 dark:text-amber-200">
                          需要重点修改的句子（{resolvedFlaggedExcerpts.length} 处）
                        </p>
                        <ul className="space-y-1.5">
                          {resolvedFlaggedExcerpts.map((item, idx) => (
                            <li key={`${item.text.slice(0, 24)}-${idx}`} className="flex flex-wrap items-start justify-between gap-2 rounded bg-background/85 px-2 py-1.5">
                              <div className="min-w-0 flex-1 space-y-0.5">
                                {item.reason ? <p className="font-medium text-destructive">{item.reason}</p> : null}
                                <p className="break-words text-[11px] text-muted-foreground">“{item.text}”</p>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 shrink-0 px-2 text-[11px]"
                                onClick={() => locateExcerptInEditor(item.text)}
                              >
                                定位到正文
                              </Button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <div>
                      <Label htmlFor="letter-content">正文</Label>

                      <details className="group mt-1.5 rounded-md border border-dashed bg-muted/20">
                        <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 px-2.5 py-1.5 text-xs text-muted-foreground">
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
                          插入客户信息占位符（发送时自动替换成真实内容）
                        </summary>
                        <PlaceholderBar
                          className="border-0 bg-transparent"
                          defs={placeholderDefs}
                          values={placeholderValues}
                          onInsert={(def) => insertPlaceholder(def.token)}
                          disabled={sending}
                        />
                      </details>

                      <div id="letter-content" className="mt-2">
                        <LetterEditor
                          key={letterId}
                          ref={editorRef}
                          className={isDraftReview ? 'min-h-[20rem]' : undefined}
                          value={content ?? ''}
                          onChange={(html) => setValue('content', html, { shouldValidate: true, shouldDirty: true })}
                          onBlur={() => setValue('content', content ?? '', { shouldValidate: true })}
                          placeholder="写信正文…点击上方按钮可插入客户信息占位符"
                          invalid={Boolean(errors.content)}
                          readOnly={sending}
                          quotationReply={quotationReply}
                        />
                      </div>
                      {quotationReply && <p className="text-xs text-muted-foreground">{t('inbox.signatureInPreview')}</p>}
                      <FieldMessage error={errors.content?.message} />
                      {/* 实时字数与文风反馈条（回复客户场景不套用陌生开发信字数限制） */}
                      {!reply ? (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border/70 bg-muted/20 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                          <span className="tabular-nums">正文约 <strong className="text-foreground">{liveStyle.words}</strong> 词（建议 {liveStyle.wordTarget}）</span>
                          <span className="tabular-nums">最长段 {liveStyle.maxParagraphWords} 词</span>
                          <span className="tabular-nums">问句 {liveStyle.questions} 个</span>
                          {liveStyle.warnings.length === 0
                            ? <span className="text-emerald-700 dark:text-emerald-400">文风简洁自然</span>
                            : liveStyle.warnings.map((warn) => (
                                <span key={warn} className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                                  <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden />
                                  {warn}
                                </span>
                              ))}
                        </div>
                      ) : null}
                    </div>

                    {missingLabels.length > 0 ? (
                      <p className="flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                        <span>
                          以下字段在该客户档案中暂未填写，发送时将使用默认称呼：
                          <strong className="font-semibold">{missingLabels.join('、')}</strong>
                          。建议先补全客户信息，或从正文中移除它们。
                        </span>
                      </p>
                    ) : null}

                    <p className="text-2xs leading-5 text-muted-foreground">
                      定时发送与「发送后标记为已联系」在右侧「发送设置」中调整。
                    </p>
                  </TabsContent>

                  {/* ---------------- 预览 ---------------- */}
                  <TabsContent value="preview" className="space-y-3 pt-1">
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Eye className="h-3.5 w-3.5" aria-hidden />
                      邮件预览（已填入客户资料）
                    </p>

                    <div className="rounded-md border bg-muted/20">
                      <div className="space-y-1.5 border-b bg-muted/40 px-4 py-3">
                        <p className="text-xs text-muted-foreground">
                          收件人：<span className="font-medium text-foreground">{recipientEmail || '（未填写）'}</span>
                        </p>
                        {cc && <p className="break-all text-xs">{t('mail.copy')} · {cc}</p>}
                        {bcc && <p className="break-all text-xs">{t('mail.blindCopy')} · {bcc}</p>}
                        <p className="text-sm font-semibold">{preview.subject || '（未填写主题）'}</p>
                      </div>

                      {quotationReply && !currentReplyPreview?.html ? (
                        <p role={currentReplyPreview?.error ? 'alert' : 'status'} className="px-4 py-8 text-center text-sm text-muted-foreground">
                          {currentReplyPreview?.error ?? t('inbox.loadingPreview')}
                        </p>
                      ) : (currentReplyPreview?.html ?? preview.html).trim() ? (
                        <div
                          className="mail-preview max-h-[22rem] overflow-auto px-4 py-3"
                          dangerouslySetInnerHTML={{ __html: quotationReply ? currentReplyPreview?.html ?? '' : preview.html }}
                        />
                      ) : (
                        <p className="px-4 py-8 text-center text-sm text-muted-foreground">正文为空</p>
                      )}
                    </div>
                  </TabsContent>

                  {/* ---------------- 中英对照 ---------------- */}
                  <TabsContent value="bilingual" className="space-y-3 pt-1">
                    <div className="grid gap-3 lg:grid-cols-2">
                      <section className="min-w-0 rounded-xl border border-border/80 bg-card">
                        <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-2">
                          <span className="text-xs font-medium text-muted-foreground">English（原文）</span>
                          <span className="text-2xs text-muted-foreground">实际发送</span>
                        </div>
                        <div className="max-h-[24rem] space-y-2 overflow-y-auto px-4 py-3 text-sm leading-6">
                          <p className="font-semibold">{preview.subject || '（未填写主题）'}</p>
                          {englishBody.trim()
                            ? <p className="whitespace-pre-wrap break-words">{englishBody}</p>
                            : <p className="py-6 text-center text-muted-foreground">正文为空</p>}
                        </div>
                      </section>
                      <section className="min-w-0 rounded-md border bg-muted/20">
                        <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-2">
                          <span className="text-xs font-medium text-muted-foreground">中文对照</span>
                          {translating ? (
                            <span className="flex items-center gap-1.5 text-2xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" aria-hidden />正在翻译…</span>
                          ) : translation ? (
                            <span className="text-2xs text-muted-foreground">仅用于核对</span>
                          ) : null}
                        </div>
                        <div className="max-h-[24rem] space-y-2 overflow-y-auto px-4 py-3 text-sm leading-6">
                          {translationError ? (
                            <div className="space-y-2 py-4 text-center">
                              <p className="text-sm text-destructive">{translationError}</p>
                              <Button type="button" variant="outline" size="sm" onClick={() => { setTranslation(null); setTranslationSource(null); }}>重新翻译</Button>
                            </div>
                          ) : translation ? (
                            <>
                              <p className="font-semibold">{translation.subject || '（主题未翻译）'}</p>
                              <p className="whitespace-pre-wrap break-words">{translation.body}</p>
                            </>
                          ) : translating ? (
                            <div className="space-y-2 py-4"><div className="h-4 w-3/4 animate-pulse rounded bg-muted" /><div className="h-4 w-full animate-pulse rounded bg-muted" /><div className="h-4 w-5/6 animate-pulse rounded bg-muted" /></div>
                          ) : (
                            <p className="py-6 text-center text-muted-foreground">{englishBody.trim() ? '打开后会自动翻译' : '正文为空'}</p>
                          )}
                        </div>
                      </section>
                    </div>
                    <p className="text-2xs text-muted-foreground">翻译只用于核对内容，实际发送的是左侧英文原文；翻译不会修改草稿。</p>
                  </TabsContent>

                  {/* ---------------- 并排比稿 ---------------- */}
                  {compareBase ? (
                    <TabsContent value="compare" className="space-y-3 pt-1">
                      <div className="grid gap-3 lg:grid-cols-2">
                        <section className="min-w-0 rounded-xl border border-border/80 bg-muted/20">
                          <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-2">
                            <span className="text-xs font-medium text-muted-foreground">{previousSnapshot ? '改写前版本' : 'AI 原始草稿'}</span>
                            <span className="text-2xs text-muted-foreground">对比参考</span>
                          </div>
                          <div className="max-h-[24rem] space-y-2 overflow-y-auto px-4 py-3 text-sm leading-6">
                            <p className="font-semibold">{compareBase.subject || '（无主题）'}</p>
                            <p className="whitespace-pre-wrap break-words text-muted-foreground">{compareBase.contentText || '（空）'}</p>
                          </div>
                        </section>
                        <section className="min-w-0 rounded-xl border border-primary/30 bg-card">
                          <div className="flex items-center justify-between border-b bg-primary/5 px-4 py-2">
                            <span className="text-xs font-medium text-foreground">当前编辑版本</span>
                            <span className="text-2xs text-primary">实际将发送</span>
                          </div>
                          <div className="max-h-[24rem] space-y-2 overflow-y-auto px-4 py-3 text-sm leading-6">
                            <p className="font-semibold">{preview.subject || '（未填写主题）'}</p>
                            <p className="whitespace-pre-wrap break-words">{englishBody || '（空）'}</p>
                          </div>
                        </section>
                      </div>
                    </TabsContent>
                  ) : null}
                </Tabs>
              </div>
              </section>
          </div>

          {/* ---------------- 右栏：依据核对 → 审核结论 → 发送设置 ---------------- */}
          <aside className="min-w-0 space-y-4 lg:sticky lg:top-0">
            {activeLetter?.knowledgeReview?.context.playbook?.selectionReason ? (
              <section className="space-y-2.5 rounded-lg border border-border bg-card p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 font-semibold">
                    <Sparkles className="h-4 w-4 text-primary" aria-hidden />
                    开发切入点与一键重写
                  </h3>
                  {activeLetter.knowledgeReview.context.playbook.segmentName ? (
                    <Badge variant="outline" className="text-[11px]">{activeLetter.knowledgeReview.context.playbook.segmentName}</Badge>
                  ) : null}
                </div>
                <p className="break-words text-xs leading-5 text-muted-foreground">{activeLetter.knowledgeReview.context.playbook.selectionReason}</p>
                {activeLetter.knowledgeReview.context.playbook.matchedClues?.length ? (
                  <div className="flex flex-wrap gap-1">
                    {activeLetter.knowledgeReview.context.playbook.matchedClues.slice(0, 6).map((clue) => (
                      <Badge key={clue} variant="muted" className="max-w-full truncate text-[10px]" title={clue}>{clue}</Badge>
                    ))}
                  </div>
                ) : null}
                {activeLetter.knowledgeReview.context.playbook.dualAngleComparison?.rationale ? (
                  <p className="rounded-md bg-muted/40 px-2.5 py-1.5 text-[11px] leading-4 text-muted-foreground">
                    {activeLetter.knowledgeReview.context.playbook.dualAngleComparison.rationale}
                  </p>
                ) : null}
                {authUser?.role === 'admin' && activeLetter.knowledgeReview.context.experimentArm ? (
                  <p className="text-[11px] text-muted-foreground">
                    试发实验分组：<Badge variant="outline" className="text-[10px]">{activeLetter.knowledgeReview.context.experimentArm === 'treatment' ? '新版实验组' : '对照组'}</Badge>（{activeLetter.knowledgeReview.context.writingVersion}）
                  </p>
                ) : null}
                {isDraftReview && activeLetter.id ? (
                  <div className="space-y-2 border-t pt-2">
                    <Input
                      value={rewriteInstruction}
                      onChange={(e) => setRewriteInstruction(e.target.value)}
                      placeholder="可选补充要求（如：更偏采购视角、压短到 90 词）"
                      className="h-8 text-xs"
                      disabled={Boolean(regeneratingAngle) || sending || reviewBusy}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 w-full text-xs"
                      disabled={Boolean(regeneratingAngle) || sending || reviewBusy}
                      onClick={() => void handleRegenerateAngle(undefined)}
                    >
                      {regeneratingAngle === '__current__' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
                      按当前角度重新生成
                    </Button>
                    {activeLetter.knowledgeReview.context.playbook.alternatives?.length ? (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-medium text-foreground">备选角度（点击一键切换并重写）</p>
                        <ul className="space-y-1.5">
                          {activeLetter.knowledgeReview.context.playbook.alternatives.map((option) => (
                            <li key={option.code} className="rounded-md border border-border/70 bg-muted/20 p-2 text-xs">
                              <p className="font-medium text-foreground">{option.name}</p>
                              <p className="mt-0.5 break-words text-[11px] text-muted-foreground">{option.angle}</p>
                              {option.reason ? <p className="mt-0.5 text-[11px] text-muted-foreground/80">暂不首选：{option.reason}</p> : null}
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="mt-1.5 h-7 px-2 text-[11px]"
                                disabled={Boolean(regeneratingAngle) || sending || reviewBusy}
                                onClick={() => void handleRegenerateAngle(option.code)}
                              >
                                {regeneratingAngle === option.code ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Sparkles className="h-3 w-3" aria-hidden />}
                                改用此角度重写
                              </Button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : activeLetter.knowledgeReview.context.playbook.alternatives?.length ? (
                  <details className="space-y-1 text-muted-foreground">
                    <summary className="cursor-pointer font-medium text-foreground">备选角度</summary>
                    <ul className="space-y-1 pl-4">
                      {activeLetter.knowledgeReview.context.playbook.alternatives.map(option => (
                        <li key={option.code} className="list-disc break-words">{option.name} · {option.angle}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </section>
            ) : null}
            {isDraftReview ? (
              <section className="rounded-lg border border-border bg-card">
                <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                    <ShieldCheck className="h-4 w-4 text-primary" aria-hidden />
                    审核结论
                  </h3>
                  <Badge variant={statusView.variant}>{statusView.label}</Badge>
                </div>
                <div className="space-y-2 p-3">
                  <p className="text-xs leading-5 text-muted-foreground">{statusView.description}</p>
                  <p className="text-2xs leading-5 text-muted-foreground">
                    通过后才会真正发给客户；标记不通过不会发送。签名和 logo 已在正文末尾，可直接核对。
                  </p>
                </div>
              </section>
            ) : null}

            {activeLetter?.id || initialDraft?.analysisId ? (
            <section className="rounded-lg border border-border bg-card p-3">
              <KnowledgeReviewPanel
                letterId={activeLetter?.id}
                analysisId={initialDraft?.analysisId}
                currentBody={htmlToPlainText(content ?? '')}
                currentSubject={subject}
              />
            </section>
            ) : null}

            <section className="rounded-lg border border-border bg-card p-3">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                <CalendarClock className="h-4 w-4 text-muted-foreground" aria-hidden />
                发送设置
              </h3>
              {!quotationReply && attachments.length > 0 ? (
                <>
                  <details className="mt-2.5 rounded-md border border-dashed bg-muted/20 p-2">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <Paperclip className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                        随信附加产品/客户资料
                      </span>
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        已选 {selectedAttachmentIds.length}/5
                      </span>
                    </summary>
                    <ul className="mt-2 max-h-36 space-y-1.5 overflow-y-auto text-xs">
                      {attachments.map((file) => {
                        const checked = selectedAttachmentIds.includes(file.id);
                        return (
                          <li key={file.id} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              id={`letter-att-${file.id}`}
                              checked={checked}
                              disabled={!checked && selectedAttachmentIds.length >= 5}
                              onChange={(e) => {
                                setSelectedAttachmentIds((prev) =>
                                  e.target.checked
                                    ? [...prev.slice(0, 4), file.id]
                                    : prev.filter((id) => id !== file.id),
                                );
                              }}
                              className="h-3.5 w-3.5 rounded border-border"
                            />
                            <label htmlFor={`letter-att-${file.id}`} className="min-w-0 flex-1 cursor-pointer truncate" title={file.originalName}>
                              {file.originalName}
                            </label>
                            <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">{Math.max(1, Math.ceil(file.size / 1024))} KB</span>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                  <Separator className="my-3" />
                </>
              ) : null}
              <div className="mt-2.5 space-y-1">
                <Label htmlFor="scheduled-mail-at" className="text-xs font-normal text-muted-foreground">定时发送（可选）</Label>
                <Input
                  id="scheduled-mail-at"
                  type="datetime-local"
                  className="h-9"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  disabled={sending || reviewBusy}
                />
                <p className="text-2xs leading-5 text-muted-foreground">
                  {scheduledAt ? `将在 ${formatDateTime(scheduledAt)} 发送（本地时间）` : '留空表示通过后立即发送。'}
                </p>
              </div>

              <Separator className="my-3" />

              <div className="flex items-start gap-2.5">
                <Switch
                  id="letter-mark-developed"
                  className="mt-0.5"
                  checked={Boolean(markAsDeveloped)}
                  disabled={sending || reviewBusy}
                  onCheckedChange={(checked) => setValue('markAsDeveloped', checked)}
                />
                <div className="min-w-0">
                  <Label htmlFor="letter-mark-developed" className="cursor-pointer text-sm font-medium">
                    发送成功后标记为「已联系」
                  </Label>
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                    关闭后客户状态保持不变，开发信仍会记入历史。发送方式：{MAIL_CHANNEL_LABEL[activeChannel] ?? activeChannel}。
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-lg border border-border bg-card p-3">
              <h3 className="text-[0.8125rem] font-semibold">基础发送检查</h3>
              <ul className="mt-2 space-y-2">
                {preflight.map((item) => (
                  <li key={item.label} className="flex items-start gap-2 text-xs leading-5">
                    {item.ok ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden /> : <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden />}
                    <span className="min-w-0">
                      <span className="font-medium">{item.label}</span>
                      <span className="block break-words text-[11px] text-muted-foreground">{item.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </DialogBody>

        <DialogFooter className="items-center">
          <span className="mr-auto hidden text-2xs text-muted-foreground lg:inline">
            {isDraftReview
              ? queueProgress?.hasNext
                ? `Ctrl/Cmd + Enter ${primaryLabel} · Ctrl/Cmd + Shift + Enter 通过并打开下一封 · Alt+[/] 切换`
                : `Ctrl/Cmd + Enter ${primaryLabel} · Ctrl/Cmd + S 存草稿`
              : reply
                ? 'Ctrl/Cmd + Enter 发送回复 · Ctrl/Cmd + S 存草稿'
                : 'Ctrl/Cmd + Enter 发送 · Ctrl/Cmd + S 存草稿'}
          </span>
          <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)} disabled={sending || reviewBusy}>
            取消
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void submit(true)}
            loading={sending}
            disabled={sending || reviewBusy}
          >
            {!sending ? <Save className="h-3.5 w-3.5" aria-hidden /> : null}
            存草稿
          </Button>

          {isDraftReview ? (
            review?.decision === 'rejected' ? (
              <Button
                type="button"
                variant="ghost"
                className="text-muted-foreground"
                onClick={() => void decide('clear')}
                disabled={sending || reviewBusy}
                title="清掉不通过标记，草稿回到待审核"
              >
                {!reviewBusy ? <RotateCcw className="h-3.5 w-3.5" aria-hidden /> : null}
                撤销标记
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={() => void decide('reject')}
                disabled={sending || reviewBusy}
                title="这封草稿不发给客户；不用写理由，随时可以撤销或改为通过"
              >
                {!reviewBusy ? <CircleSlash className="h-3.5 w-3.5" aria-hidden /> : null}
                不通过
              </Button>
            )
          ) : null}

          {isDraftReview && queueProgress?.hasNext && onAdvanceNext ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => void primaryAction(true)}
              loading={sending || reviewBusy}
              disabled={primaryDisabled}
              title="通过并发送当前草稿后，自动打开队列中的下一封（Ctrl/Cmd + Shift + Enter）"
            >
              {!sending && !reviewBusy ? <ArrowRight className="h-3.5 w-3.5" aria-hidden /> : null}
              通过并下一封
            </Button>
          ) : null}

          <Button
            type="button"
            onClick={() => void primaryAction(false)}
            loading={sending || reviewBusy}
            disabled={primaryDisabled}
            title={primaryTitle}
          >
            {!sending && !reviewBusy ? (
              isDraftReview ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Send className="h-3.5 w-3.5" aria-hidden />
            ) : null}
            {primaryLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
