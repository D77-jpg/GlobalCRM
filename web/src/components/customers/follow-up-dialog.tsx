/**
 * 一站式客户跟进抽屉（原新增/编辑跟进弹窗升级版）
 * ------------------------------------------------------------------
 * 右侧滑出抽屉，保持左侧客户档案始终可见、零跳转：
 *   1) 记跟进：快速勾选方式/结果/下次日期并记录文本（编辑模式默认仅展示此页签）
 *   2) 发邮件 · AI 起草：免占位符轻发件 + 一键 AI 起草 + 免 Token 中文核对，发送后自动写入跟进记录
 *   3) 社媒跟进：WhatsApp / LinkedIn / Instagram AI 话术起草 + 一键复制/唤起并自动记入跟进记录
 *   4) 发报价：查看该客户关联报价单、一键带入邮件发报价或跳转新建，发送后同步记跟进
 */
import * as React from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import {
  BadgeDollarSign,
  Check,
  Copy,
  ExternalLink,
  Languages,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  NotebookPen,
  Phone,
  ReceiptText,
  Send,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label, FieldMessage, RequiredMark } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { LinkedInIcon, WhatsAppIcon } from '@/components/common/brand-icons';
import { ApiClientError, apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { toInputDate } from '@/lib/format';
import { draftTextToHtml } from '@/lib/outreach-composer';
import { cn } from '@/lib/utils';
import {
  defaultFollowUpFormValues,
  followUpFormSchema,
  type FollowUpFormValues,
} from '@/lib/validators';
import { FOLLOW_UP_METHOD_OPTIONS, FOLLOW_UP_RESULT_OPTIONS, ROUTES } from '@/constants';
import { useFollowUpStore } from '@/store/followup.store';
import { useSaveShortcut } from '@/hooks/use-ui';
import { useI18n } from '@/i18n';
import type {
  Customer,
  FollowUp,
  FollowUpInput,
  FollowUpMethod,
  FollowUpResult,
  MultiChannelDraftResult,
  Quotation,
} from '@/types';
import type { MailTranslationResult } from '@/components/workbench/bilingual-mail-body';

export type FollowUpActionTab = 'log' | 'email' | 'social' | 'quote';

export interface FollowUpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName?: string;
  customer?: Customer | null;
  initialTab?: FollowUpActionTab;
  refreshDetail?: boolean;
  /** 传入已有跟进记录则为「编辑模式」，为空则是「新增模式」 */
  followUp?: FollowUp | null;
  /** 保存（新增 / 编辑）或发信/报价成功后回调 */
  onSaved?: () => void;
  onSavedAndNext?: () => void;
  /** 可选：需要加附件/定时/模板占位符时切到完整发件窗 */
  onOpenAdvancedLetter?: () => void;
}

function toPayload(values: FollowUpFormValues): FollowUpInput {
  const date = (value?: string): string | null | undefined => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
  };
  return {
    method: values.method,
    content: values.content.trim(),
    result: values.result,
    followUpAt: values.followUpAt?.trim() ? values.followUpAt.trim() : undefined,
    nextFollowUpAt: date(values.nextFollowUpAt),
  };
}

function toFormValues(followUp: FollowUp): FollowUpFormValues {
  return {
    method: followUp.method,
    content: followUp.content,
    result: followUp.result,
    followUpAt: toInputDate(followUp.followUpAt),
    nextFollowUpAt: toInputDate(followUp.nextFollowUpAt),
  };
}

function extractPhoneDigits(raw?: string): string {
  if (!raw) return '';
  if (/wa\.me\/(\d{7,15})/i.test(raw)) {
    return raw.match(/wa\.me\/(\d{7,15})/i)?.[1] ?? '';
  }
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? digits : '';
}

function buildCustomerContextText(customer: Customer | null, fallbackName?: string): string {
  if (!customer) {
    return `Customer: ${fallbackName || 'Buyer'}. Please draft a concise, professional B2B follow-up message.`;
  }
  const parts = [
    `Contact: ${customer.name}${customer.title ? ` (${customer.title})` : ''}`,
    customer.company ? `Company: ${customer.company}` : '',
    customer.country ? `Country: ${customer.country}` : '',
    customer.industry ? `Industry: ${customer.industry}` : '',
    customer.interestedProducts ? `Interested products: ${customer.interestedProducts}` : '',
    customer.expectedQuantity ? `Expected qty: ${customer.expectedQuantity}` : '',
    customer.targetPrice ? `Target price: ${customer.targetPrice}` : '',
    customer.requirementNotes ? `Requirements: ${customer.requirementNotes}` : '',
    customer.notes ? `Notes: ${customer.notes}` : '',
  ].filter(Boolean);
  return parts.join('\n');
}

function Field({
  label,
  required,
  error,
  hint,
  htmlFor,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  htmlFor: string;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className={className}>
      <Label htmlFor={htmlFor} invalid={Boolean(error)}>
        {label}
        {required ? <RequiredMark /> : null}
      </Label>
      <div className="mt-1.5">{children}</div>
      <FieldMessage error={error} hint={error ? undefined : hint} />
    </div>
  );
}

export function FollowUpDialog({
  open,
  onOpenChange,
  customerId,
  customerName,
  customer: customerProp,
  initialTab = 'log',
  refreshDetail = true,
  followUp,
  onSaved,
  onSavedAndNext,
  onOpenAdvancedLetter,
}: FollowUpDialogProps): React.JSX.Element {
  const { t } = useI18n();
  const createFollowUp = useFollowUpStore((state) => state.createFollowUp);
  const updateFollowUp = useFollowUpStore((state) => state.updateFollowUp);
  const fetchFollowUps = useFollowUpStore((state) => state.fetchFollowUps);
  const fetchTimeline = useFollowUpStore((state) => state.fetchTimeline);
  const isEdit = Boolean(followUp);

  const [activeTab, setActiveTab] = React.useState<FollowUpActionTab>(isEdit ? 'log' : initialTab);
  const [submitting, setSubmitting] = React.useState(false);
  const submission = React.useRef(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

  // Loaded customer profile (used when caller only passed customerId)
  const [loadedCustomer, setLoadedCustomer] = React.useState<Customer | null>(customerProp ?? null);
  const activeCustomer = customerProp ?? loadedCustomer;
  const displayName = activeCustomer?.name || customerName || '';
  const displayCompany = activeCustomer?.company || '';

  // Tab 2: Quick Email + AI Draft + 0-Token Chinese Preview
  const [emailTo, setEmailTo] = React.useState('');
  const [emailSubject, setEmailSubject] = React.useState('');
  const [emailBody, setEmailBody] = React.useState('');
  const [emailGuide, setEmailGuide] = React.useState('');
  const [emailZh, setEmailZh] = React.useState('');
  const [draftingEmail, setDraftingEmail] = React.useState(false);
  const [translatingEmail, setTranslatingEmail] = React.useState(false);
  const [sendingEmail, setSendingEmail] = React.useState<'send' | 'draft' | null>(null);

  // Tab 3: Social Follow-Up (WhatsApp / LinkedIn / Instagram)
  const [socialChannel, setSocialChannel] = React.useState<'whatsapp' | 'linkedin' | 'instagram'>('whatsapp');
  const [socialGuide, setSocialGuide] = React.useState('');
  const [socialText, setSocialText] = React.useState('');
  const [socialZh, setSocialZh] = React.useState('');
  const [draftingSocial, setDraftingSocial] = React.useState(false);
  const [loggingSocial, setLoggingSocial] = React.useState(false);

  // Tab 4: Quotations
  const [quotations, setQuotations] = React.useState<Quotation[]>([]);
  const [loadingQuotes, setLoadingQuotes] = React.useState(false);
  const [loggingQuoteId, setLoggingQuoteId] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    formState: { errors },
  } = useForm<FollowUpFormValues>({
    resolver: zodResolver(followUpFormSchema),
    defaultValues: { ...defaultFollowUpFormValues },
    mode: 'onBlur',
  });

  // Reset state whenever drawer opens
  React.useEffect(() => {
    if (!open) return;
    setActiveTab(isEdit ? 'log' : initialTab);
    reset(followUp ? toFormValues(followUp) : { ...defaultFollowUpFormValues });
    setServerError(null);
    setEmailGuide('');
    setEmailZh('');
    setSocialGuide('');
    setSocialZh('');
    if (customerProp) {
      setLoadedCustomer(customerProp);
      setEmailTo(customerProp.email ?? '');
      const firstName = customerProp.name?.split(/\s+/)[0] || 'there';
      const subjectHint = customerProp.interestedProducts
        ? `Follow-up on ${customerProp.interestedProducts}`
        : customerProp.company
          ? `Quick follow-up — ${customerProp.company}`
          : 'Quick follow-up';
      setEmailSubject(subjectHint);
      setEmailBody(`Hi ${firstName},\n\nFollowing up on our previous note — please let me know if you need any samples, specs, or updated pricing.\n\nBest regards,`);
    } else if (customerId) {
      void apiGet<Customer>(`/customers/${customerId}`)
        .then((c) => {
          setLoadedCustomer(c);
          setEmailTo(c.email ?? '');
          const firstName = c.name?.split(/\s+/)[0] || 'there';
          setEmailSubject(
            c.interestedProducts
              ? `Follow-up on ${c.interestedProducts}`
              : c.company
                ? `Quick follow-up — ${c.company}`
                : 'Quick follow-up',
          );
          setEmailBody(`Hi ${firstName},\n\nFollowing up on our previous note — please let me know if you need any samples, specs, or updated pricing.\n\nBest regards,`);
        })
        .catch(() => undefined);
    }
  }, [open, isEdit, initialTab, followUp, reset, customerProp, customerId]);

  // Load quotations when switching to Quote tab
  React.useEffect(() => {
    if (!open || activeTab !== 'quote' || !customerId) return;
    setLoadingQuotes(true);
    void apiGet<Quotation[]>(`/customers/${customerId}/quotations`)
      .then((rows) => setQuotations(Array.isArray(rows) ? rows : []))
      .catch(() => setQuotations([]))
      .finally(() => setLoadingQuotes(false));
  }, [open, activeTab, customerId]);

  const methodValue = watch('method');
  const resultValue = watch('result');

  const submit = React.useCallback(async (advance = false) => {
    await handleSubmit(async (values) => {
      if (submission.current) return;
      submission.current = true;
      setSubmitting(true);
      setServerError(null);
      try {
        if (followUp) {
          await updateFollowUp(customerId, followUp.id, toPayload(values));
          toast.success(t('followup.updated'));
        } else {
          await createFollowUp(customerId, toPayload(values), { refreshDetail });
          toast.success(t('followup.saved'));
        }
        if (advance && onSavedAndNext) onSavedAndNext();
        else {
          onSaved?.();
          onOpenChange(false);
        }
      } catch (error) {
        if (error instanceof ApiClientError) {
          for (const detail of error.details) {
            const field = (detail.path ?? detail.field ?? '').split('.').pop();
            if (field && field in defaultFollowUpFormValues && detail.message) {
              setError(field as keyof FollowUpFormValues, { message: detail.message });
            }
          }
          setServerError(error.message);
        } else {
          setServerError(error instanceof Error ? error.message : t('followup.saveFailed'));
        }
      } finally {
        submission.current = false;
        setSubmitting(false);
      }
    })();
  }, [handleSubmit, customerId, refreshDetail, followUp, createFollowUp, updateFollowUp, onOpenChange, onSaved, onSavedAndNext, setError, t]);

  useSaveShortcut(() => {
    if (open && activeTab === 'log' && !submitting) void submit();
  }, open && activeTab === 'log' && !submitting);

  const fieldError = (name: keyof FollowUpFormValues): string | undefined => errors[name]?.message;

  const setQuickNextDate = (offsetDays: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    setValue('nextFollowUpAt', iso, { shouldValidate: true, shouldDirty: true });
  };

  /* -------------------- Tab 2: Quick AI Email -------------------- */
  const translateEmailNow = async (subj: string, body: string) => {
    if (!body.trim()) return;
    setTranslatingEmail(true);
    try {
      const tr = await apiPost<MailTranslationResult>('/workbench/translate-bilingual', {
        subject: subj.trim().slice(0, 450) || undefined,
        body: body.trim().slice(0, 12000),
      });
      setEmailZh(tr.body || '');
    } catch {
      // ignore transient mt errors
    } finally {
      setTranslatingEmail(false);
    }
  };

  const handleAiDraftEmail = async () => {
    setDraftingEmail(true);
    try {
      const res = await apiPost<MultiChannelDraftResult>('/workbench/draft-inquiry', {
        customerId,
        channel: 'email',
        scenario: 'followup',
        contactName: displayName || undefined,
        inboundText: buildCustomerContextText(activeCustomer, displayName),
        instruction: emailGuide.trim() || '请用自然简洁的商务英文写一封跟进邮件，不要带任何 {{占位符}}，直接称呼对方姓名。',
      });
      const picked = res.drafts?.B || res.drafts?.A || res.drafts?.K;
      if (picked?.subject) setEmailSubject(picked.subject);
      if (picked?.body) {
        setEmailBody(picked.body);
        void translateEmailNow(picked.subject || emailSubject, picked.body);
      }
      toast.success('AI 已起草跟进邮件');
    } catch (err) {
      toast.error(toErrorMessage(err, 'AI 起草失败'));
    } finally {
      setDraftingEmail(false);
    }
  };

  const handleSendQuickEmail = async (saveAsDraft: boolean) => {
    const to = emailTo.trim();
    if (!to) {
      toast.error('请先填写收件人邮箱');
      return;
    }
    if (!emailSubject.trim() || !emailBody.trim()) {
      toast.error('请填写邮件主题和正文');
      return;
    }
    setSendingEmail(saveAsDraft ? 'draft' : 'send');
    try {
      await apiPost(`/customers/${customerId}/letters`, {
        subject: emailSubject.trim(),
        content: draftTextToHtml(emailBody),
        recipientEmail: to,
        saveAsDraft,
      });
      if (!saveAsDraft) {
        await createFollowUp(
          customerId,
          {
            method: 'email',
            result: 'no_reply',
            content: `已发送跟进邮件：${emailSubject.trim()}`,
          },
          { refreshDetail },
        ).catch(() => undefined);
      }
      void fetchFollowUps(customerId);
      void fetchTimeline(customerId);
      onSaved?.();
      toast.success(saveAsDraft ? '邮件草稿已保存' : '邮件已提交发送，并已自动记入跟进记录');
      onOpenChange(false);
    } catch (err) {
      toast.error(toErrorMessage(err, saveAsDraft ? '保存草稿失败' : '发送邮件失败'));
    } finally {
      setSendingEmail(null);
    }
  };

  /* -------------------- Tab 3: Social Follow-Up -------------------- */
  const handleAiDraftSocial = async () => {
    setDraftingSocial(true);
    try {
      const channelParam = socialChannel === 'whatsapp' ? 'whatsapp' : socialChannel === 'instagram' ? 'instagram' : 'chat';
      const res = await apiPost<MultiChannelDraftResult>('/workbench/draft-inquiry', {
        customerId,
        channel: channelParam,
        scenario: 'followup',
        contactName: displayName || undefined,
        inboundText: buildCustomerContextText(activeCustomer, displayName),
        instruction:
          socialGuide.trim() ||
          `请为 ${socialChannel === 'whatsapp' ? 'WhatsApp' : socialChannel === 'linkedin' ? 'LinkedIn' : 'Instagram'} 起草一段简短、自然、适合聊天框直接发出的外贸跟进消息（不超过 60 词，不要邮件落款）。`,
      });
      const picked = res.drafts?.A || res.drafts?.B || res.drafts?.K;
      const nextText = picked?.body?.trim() || '';
      if (nextText) {
        setSocialText(nextText);
        void apiPost<MailTranslationResult>('/workbench/translate-bilingual', { body: nextText.slice(0, 6000) })
          .then((tr) => setSocialZh(tr.body || ''))
          .catch(() => undefined);
      }
      toast.success('AI 已生成社媒跟进话术');
    } catch (err) {
      toast.error(toErrorMessage(err, '生成社媒话术失败'));
    } finally {
      setDraftingSocial(false);
    }
  };

  const handleCopyAndLogSocial = async (openWa: boolean) => {
    const text = socialText.trim();
    if (!text) {
      toast.error('请先填写或 AI 生成话术');
      return;
    }
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    if (openWa) {
      const digits = extractPhoneDigits(activeCustomer?.whatsapp) || extractPhoneDigits(activeCustomer?.phone);
      if (digits) {
        window.open(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      } else {
        window.open('https://web.whatsapp.com', '_blank', 'noopener,noreferrer');
      }
    }
    setLoggingSocial(true);
    try {
      const label = socialChannel === 'whatsapp' ? 'WhatsApp' : socialChannel === 'linkedin' ? 'LinkedIn' : 'Instagram';
      await createFollowUp(
        customerId,
        {
          method: socialChannel === 'whatsapp' ? 'whatsapp' : 'chat',
          result: 'no_reply',
          content: `【${label} 社媒跟进】${text.slice(0, 600)}`,
        },
        { refreshDetail },
      );
      void fetchFollowUps(customerId);
      void fetchTimeline(customerId);
      onSaved?.();
      toast.success(openWa ? '已唤起 WhatsApp 并自动记入跟进记录' : `已复制 ${label} 话术并自动记入跟进记录`);
      onOpenChange(false);
    } catch (err) {
      toast.error(toErrorMessage(err, '记录跟进失败'));
    } finally {
      setLoggingSocial(false);
    }
  };

  /* -------------------- Tab 4: Quote Follow-Up -------------------- */
  const handleBringQuoteToEmail = (q: Quotation) => {
    const firstName = displayName.split(/\s+/)[0] || 'there';
    const itemsLine = (q.items ?? [])
      .slice(0, 5)
      .map((item) => {
        const spec = [item.model, item.colorSpec].filter(Boolean).join(' / ');
        return `- ${item.productName}${spec ? ` (${spec})` : ''}: ${item.quantity} pcs × ${q.currency} ${item.unitPrice}`;
      })
      .join('\n');
    setEmailSubject(`Quotation ${q.quotationNo}${displayCompany ? ` — ${displayCompany}` : ''}`);
    setEmailBody(
      `Hi ${firstName},\n\nPlease find below our quotation summary (${q.quotationNo}, total ${q.currency} ${Number(q.totalAmount ?? 0).toLocaleString()}):\n\n${itemsLine || `Total amount: ${q.currency} ${Number(q.totalAmount ?? 0).toLocaleString()}`}\n\nPlease let us know if you would like any adjustments on quantity tiers, packaging details, or sampling.\n\nBest regards,`,
    );
    setActiveTab('email');
    toast.success(`已将报价单 ${q.quotationNo} 带入邮件草稿`);
  };

  const handleLogQuoteFollowUp = async (q: Quotation) => {
    setLoggingQuoteId(q.id);
    try {
      await createFollowUp(
        customerId,
        {
          method: 'email',
          result: 'quoted',
          content: `已跟进/发送报价单 ${q.quotationNo}（${q.currency} ${Number(q.totalAmount ?? 0).toLocaleString()}）`,
        },
        { refreshDetail },
      );
      void fetchFollowUps(customerId);
      void fetchTimeline(customerId);
      onSaved?.();
      toast.success(`已将报价单 ${q.quotationNo} 记入客户跟进`);
      onOpenChange(false);
    } catch (err) {
      toast.error(toErrorMessage(err, '写入跟进记录失败'));
    } finally {
      setLoggingQuoteId(null);
    }
  };

  const drawerBusy = submitting || sendingEmail !== null || loggingSocial || loggingQuoteId !== null;

  return (
    <Dialog open={open} onOpenChange={(next) => !drawerBusy && onOpenChange(next)}>
      <DialogContent
        className="left-auto right-0 top-0 bottom-0 flex h-dvh max-h-dvh w-full max-w-[660px] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-y-0 border-r-0 border-l border-border bg-card p-0 shadow-2xl sm:rounded-l-2xl"
        data-no-translate
      >
        <DialogHeader className="shrink-0 border-b border-border/80 bg-surface/60 px-5 py-3.5">
          <DialogTitle className="flex items-center gap-2 text-base">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-xs">
              <NotebookPen className="h-3.5 w-3.5" aria-hidden />
            </span>
            <span>{isEdit ? t('followup.edit') : '客户一站式跟进'}</span>
            {displayName ? (
              <span className="truncate text-xs font-normal text-muted-foreground">
                · {displayName}{displayCompany ? `（${displayCompany}）` : ''}
              </span>
            ) : null}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {isEdit
              ? t('followup.editHint')
              : '不跳离当前客户页：记录跟进、AI 写邮件、发社媒话术或推进报价，发完自动归档到客户时间线。'}
          </DialogDescription>

          {!isEdit ? (
            <div className="mt-2.5 grid grid-cols-4 gap-1 rounded-xl border border-border/80 bg-card p-1" role="tablist" aria-label="跟进操作入口">
              {(
                [
                  ['log', '记跟进', NotebookPen],
                  ['email', '发邮件 · AI', Mail],
                  ['social', '社媒跟进', MessageCircle],
                  ['quote', '发报价', BadgeDollarSign],
                ] as const
              ).map(([tabKey, label, Icon]) => {
                const active = activeTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tabKey)}
                    className={cn(
                      'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors',
                      active
                        ? 'bg-foreground text-background shadow-xs'
                        : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </DialogHeader>

        {/* ==================== TAB 1: LOG FOLLOW-UP ==================== */}
        {activeTab === 'log' ? (
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {serverError ? (
                <Alert variant="destructive">
                  <TriangleAlert aria-hidden />
                  <AlertDescription>{serverError}</AlertDescription>
                </Alert>
              ) : null}

              <Field label={t('followup.method')} required htmlFor="fu-method" error={fieldError('method')}>
                <div id="fu-method" className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('followup.method')}>
                  {FOLLOW_UP_METHOD_OPTIONS.map((option) => {
                    const active = methodValue === option.value;
                    const isWa = option.value === 'whatsapp';
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setValue('method', option.value as FollowUpMethod, { shouldValidate: true })}
                        className={cn(
                          'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          active
                            ? isWa
                              ? 'border-[#16a34a] bg-[#16a34a] text-white shadow-xs'
                              : 'border-foreground bg-foreground text-background shadow-xs'
                            : 'border-border bg-card text-foreground/85 hover:border-foreground/40 hover:bg-surface',
                        )}
                      >
                        {option.value === 'email' ? (
                          <Mail className="h-3.5 w-3.5" aria-hidden />
                        ) : option.value === 'whatsapp' ? (
                          <WhatsAppIcon monochrome={active} className="h-3.5 w-3.5" />
                        ) : option.value === 'phone' ? (
                          <Phone className="h-3.5 w-3.5" aria-hidden />
                        ) : option.value === 'chat' ? (
                          <MessageSquare className="h-3.5 w-3.5" aria-hidden />
                        ) : (
                          <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
                        )}
                        <span>{t(`followup.method.${option.value}`)}</span>
                      </button>
                    );
                  })}
                </div>
              </Field>

              <Field label={t('followup.result')} required htmlFor="fu-result" error={fieldError('result')}>
                <div id="fu-result" className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('followup.result')}>
                  {FOLLOW_UP_RESULT_OPTIONS.map((option) => {
                    const active = resultValue === option.value;
                    const tone =
                      option.value === 'won' || option.value === 'interested'
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : option.value === 'quoted' || option.value === 'negotiating' || option.value === 'replied'
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-foreground bg-foreground text-background';
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setValue('result', option.value as FollowUpResult, { shouldValidate: true })}
                        className={cn(
                          'inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          active
                            ? tone
                            : 'border-border bg-surface/60 text-muted-foreground hover:border-foreground/40 hover:bg-card hover:text-foreground',
                        )}
                      >
                        {t(`followup.result.${option.value}`)}
                      </button>
                    );
                  })}
                </div>
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('followup.date')} htmlFor="fu-at" error={fieldError('followUpAt')} hint={t('followup.todayHint')}>
                  <Input
                    id="fu-at"
                    type="date"
                    className="h-9 text-xs"
                    invalid={Boolean(errors.followUpAt)}
                    autoComplete="off"
                    {...register('followUpAt')}
                  />
                </Field>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="fu-next" invalid={Boolean(errors.nextFollowUpAt)}>
                      {t('followup.nextDate')}
                    </Label>
                    <div className="flex items-center gap-1">
                      {([
                        ['明天', 1],
                        ['3天后', 3],
                        ['7天后', 7],
                      ] as const).map(([label, days]) => (
                        <button
                          key={label}
                          type="button"
                          onClick={() => setQuickNextDate(days)}
                          className="rounded border border-dashed border-border bg-surface px-1.5 py-0.5 text-[10.5px] text-muted-foreground transition-colors hover:border-foreground hover:bg-card hover:text-foreground"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-1.5">
                    <Input
                      id="fu-next"
                      type="date"
                      className="h-9 text-xs"
                      invalid={Boolean(errors.nextFollowUpAt)}
                      autoComplete="off"
                      {...register('nextFollowUpAt')}
                    />
                  </div>
                  <FieldMessage error={fieldError('nextFollowUpAt')} hint={fieldError('nextFollowUpAt') ? undefined : t('followup.nextHint')} />
                </div>
              </div>

              <Field
                label={t('followup.content')}
                required
                htmlFor="fu-content"
                error={fieldError('content')}
              >
                <Textarea
                  id="fu-content"
                  rows={5}
                  className="min-h-[120px] resize-y text-sm leading-6"
                  placeholder="简要记录本次沟通过程、客户反馈或下一步约定…"
                  invalid={Boolean(errors.content)}
                  {...register('content')}
                />
              </Field>
            </div>

            <DialogFooter className="shrink-0 bg-surface/50 px-5 py-3.5">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={submitting}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" size="sm" loading={submitting}>
                {t(isEdit ? 'common.save' : 'followup.save')}
              </Button>
              {onSavedAndNext && (
                <Button type="button" variant="outline" size="sm" disabled={submitting} onClick={() => void submit(true)}>
                  {t('account.boardSaveNext')}
                </Button>
              )}
            </DialogFooter>
          </form>
        ) : null}

        {/* ==================== TAB 2: QUICK EMAIL + AI DRAFT ==================== */}
        {activeTab === 'email' ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4 text-xs">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/20 bg-primary/[0.04] p-2.5">
                <Input
                  className="h-8 flex-1 bg-card text-xs"
                  placeholder="可选提示：例如「礼貌跟进上次报价」「询问打样确认进度」"
                  value={emailGuide}
                  onChange={(e) => setEmailGuide(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5 px-3 text-xs"
                  loading={draftingEmail}
                  onClick={() => void handleAiDraftEmail()}
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  AI 起草邮件
                </Button>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <Label htmlFor="fu-email-to" className="text-xs">收件人邮箱 *</Label>
                  <Input
                    id="fu-email-to"
                    type="email"
                    className="mt-1 h-9 text-xs"
                    placeholder="buyer@company.com"
                    value={emailTo}
                    onChange={(e) => setEmailTo(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="fu-email-subject" className="text-xs">邮件主题 *</Label>
                  <Input
                    id="fu-email-subject"
                    className="mt-1 h-9 text-xs"
                    placeholder="Follow-up on your inquiry"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="fu-email-body" className="text-xs">英文正文（已去除占位符，所见即所发）</Label>
                  <button
                    type="button"
                    disabled={translatingEmail || !emailBody.trim()}
                    onClick={() => void translateEmailNow(emailSubject, emailBody)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
                  >
                    {translatingEmail ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Languages className="h-3 w-3" aria-hidden />}
                    免 Token 中文核对
                  </button>
                </div>
                <Textarea
                  id="fu-email-body"
                  rows={8}
                  className="mt-1.5 min-h-[170px] font-sans text-sm leading-6"
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                />
              </div>

              {emailZh ? (
                <div className="rounded-xl border border-border/80 bg-surface/55 p-3">
                  <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                    <Languages className="h-3.5 w-3.5" aria-hidden />
                    中文实时核对（仅自己看，不发送）
                  </p>
                  <p className="whitespace-pre-wrap text-xs leading-6 text-foreground/90">{emailZh}</p>
                </div>
              ) : null}
            </div>

            <DialogFooter className="shrink-0 flex-wrap items-center justify-between gap-2 bg-surface/50 px-5 py-3.5 sm:justify-between">
              <div className="flex items-center gap-2">
                {onOpenAdvancedLetter ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenAdvancedLetter();
                    }}
                  >
                    高级模板 / 加附件 / 定时发送
                  </Button>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={sendingEmail === 'draft'}
                  disabled={sendingEmail !== null}
                  onClick={() => void handleSendQuickEmail(true)}
                >
                  存草稿
                </Button>
                <Button
                  type="button"
                  size="sm"
                  loading={sendingEmail === 'send'}
                  disabled={sendingEmail !== null}
                  onClick={() => void handleSendQuickEmail(false)}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden />
                  发送并记跟进
                </Button>
              </div>
            </DialogFooter>
          </div>
        ) : null}

        {/* ==================== TAB 3: SOCIAL FOLLOW-UP ==================== */}
        {activeTab === 'social' ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  ['whatsapp', 'WhatsApp'],
                  ['linkedin', 'LinkedIn'],
                  ['instagram', 'Instagram'],
                ] as const).map(([ch, label]) => {
                  const active = socialChannel === ch;
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setSocialChannel(ch)}
                      className={cn(
                        'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors',
                        active
                          ? ch === 'whatsapp'
                            ? 'border-[#16a34a] bg-[#16a34a] text-white'
                            : ch === 'linkedin'
                              ? 'border-[#0A66C2] bg-[#0A66C2] text-white'
                              : 'border-foreground bg-foreground text-background'
                          : 'border-border bg-card text-foreground/85 hover:bg-surface',
                      )}
                    >
                      {ch === 'whatsapp' ? <WhatsAppIcon monochrome={active} className="h-3.5 w-3.5" /> : null}
                      {ch === 'linkedin' ? <LinkedInIcon monochrome={active} className="h-3.5 w-3.5" /> : null}
                      <span>{label}</span>
                    </button>
                  );
                })}
                {activeCustomer?.whatsapp ? (
                  <span className="ml-auto text-[11px] text-muted-foreground">WA: {activeCustomer.whatsapp}</span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-surface/50 p-2.5">
                <Input
                  className="h-8 flex-1 bg-card text-xs"
                  placeholder="可选提示：例如「提醒已发邮件请查收」「简短询问是否需要样品」"
                  value={socialGuide}
                  onChange={(e) => setSocialGuide(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5 px-3 text-xs"
                  loading={draftingSocial}
                  onClick={() => void handleAiDraftSocial()}
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  AI 生成话术
                </Button>
              </div>

              <div>
                <Label htmlFor="fu-social-text" className="text-xs">跟进话术正文</Label>
                <Textarea
                  id="fu-social-text"
                  rows={6}
                  className="mt-1.5 min-h-[140px] text-sm leading-6"
                  placeholder="点击上方「AI 生成话术」或直接输入本次要发送的消息…"
                  value={socialText}
                  onChange={(e) => setSocialText(e.target.value)}
                />
              </div>

              {socialZh ? (
                <div className="rounded-xl border border-border/80 bg-surface/55 p-3">
                  <p className="mb-1 text-[11px] font-semibold text-muted-foreground">中文对照</p>
                  <p className="whitespace-pre-wrap text-xs leading-6 text-foreground/90">{socialZh}</p>
                </div>
              ) : null}
            </div>

            <DialogFooter className="shrink-0 bg-surface/50 px-5 py-3.5">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={loggingSocial}>
                取消
              </Button>
              {socialChannel === 'whatsapp' ? (
                <Button
                  type="button"
                  size="sm"
                  className="bg-[#16a34a] text-white hover:bg-[#15803d]"
                  loading={loggingSocial}
                  onClick={() => void handleCopyAndLogSocial(true)}
                >
                  <WhatsAppIcon monochrome className="h-3.5 w-3.5" />
                  打开 WhatsApp 并记跟进
                </Button>
              ) : null}
              <Button
                type="button"
                variant={socialChannel === 'whatsapp' ? 'outline' : 'default'}
                size="sm"
                loading={loggingSocial}
                onClick={() => void handleCopyAndLogSocial(false)}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden />
                复制话术并记跟进
              </Button>
            </DialogFooter>
          </div>
        ) : null}

        {/* ==================== TAB 4: QUOTATION FOLLOW-UP ==================== */}
        {activeTab === 'quote' ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-foreground">该客户关联报价单（{quotations.length}）</p>
                <Link
                  to={`${ROUTES.quotations}?customerId=${customerId}`}
                  onClick={() => onOpenChange(false)}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-surface"
                >
                  <BadgeDollarSign className="h-3.5 w-3.5 text-amber-600" aria-hidden />
                  新建 / 管理报价单
                  <ExternalLink className="h-3 w-3 text-muted-foreground" aria-hidden />
                </Link>
              </div>

              {loadingQuotes ? (
                <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  正在加载报价单…
                </div>
              ) : quotations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-surface/40 px-4 py-8 text-center">
                  <ReceiptText className="mx-auto h-7 w-7 text-muted-foreground/60" aria-hidden />
                  <p className="mt-2 font-medium text-foreground">该客户还没有报价单</p>
                  <p className="mt-1 text-muted-foreground">点右上角「新建 / 管理报价单」，创建完成后可一键带入邮件发送。</p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {quotations.map((q) => (
                    <li key={q.id} className="rounded-xl border border-border bg-surface/35 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground">{q.quotationNo}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            状态：{q.status} · 共 {q.items?.length ?? 0} 项产品
                          </p>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums text-foreground">
                          {q.currency} {Number(q.totalAmount ?? 0).toLocaleString()}
                        </span>
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 gap-1 px-2.5 text-[11.5px]"
                          onClick={() => handleBringQuoteToEmail(q)}
                        >
                          <Mail className="h-3 w-3" aria-hidden />
                          带入邮件发报价
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1 px-2.5 text-[11.5px]"
                          loading={loggingQuoteId === q.id}
                          onClick={() => void handleLogQuoteFollowUp(q)}
                        >
                          <Check className="h-3 w-3" aria-hidden />
                          已发出，记入跟进
                        </Button>
                        <Link
                          to={`${ROUTES.quotations}?quotationId=${q.id}&customerId=${customerId}`}
                          onClick={() => onOpenChange(false)}
                          className="ml-auto text-[11px] font-medium text-muted-foreground hover:text-foreground hover:underline"
                        >
                          查看详情 ›
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <DialogFooter className="shrink-0 bg-surface/50 px-5 py-3.5">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                关闭
              </Button>
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
