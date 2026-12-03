/**
 * 新增 / 编辑跟进记录弹窗
 * ------------------------------------------------------------------
 * - react-hook-form + zod 前端校验，与后端 createFollowUpSchema 对齐
 * - 传入 followUp 则为编辑模式（预填已有记录，提交走 updateFollowUp），否则为新增模式
 * - 方式 / 结果用 Select（Radix 不允许 value=""，这里都有默认值无需哨兵）
 * - 若填写了「下一次跟进时间」，后端会同步到客户主档，故提交成功后需要详情页刷新客户档案
 */
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { Mail, MessageSquare, MoreHorizontal, NotebookPen, Phone, TriangleAlert } from 'lucide-react';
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
import { WhatsAppIcon } from '@/components/common/brand-icons';
import { ApiClientError } from '@/lib/api';
import { toInputDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  defaultFollowUpFormValues,
  followUpFormSchema,
  type FollowUpFormValues,
} from '@/lib/validators';
import { FOLLOW_UP_METHOD_OPTIONS, FOLLOW_UP_RESULT_OPTIONS } from '@/constants';
import { useFollowUpStore } from '@/store/followup.store';
import { useSaveShortcut } from '@/hooks/use-ui';
import { useI18n } from '@/i18n';
import type { FollowUp, FollowUpInput, FollowUpMethod, FollowUpResult } from '@/types';

export interface FollowUpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName?: string;
  refreshDetail?: boolean;
  /** 传入已有跟进记录则为「编辑模式」，为空则是「新增模式」 */
  followUp?: FollowUp | null;
  /** 保存（新增 / 编辑）成功后回调：可能同步了 nextFollowUpAt，详情页据此刷新客户档案 */
  onSaved?: () => void;
  onSavedAndNext?: () => void;
}

/** 表单值 → 接口载荷（时间空串转 undefined，让后端按默认处理） */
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

/** 已有跟进记录 → 表单值（编辑模式预填，时间转成 yyyy-MM-dd） */
function toFormValues(followUp: FollowUp): FollowUpFormValues {
  return {
    method: followUp.method,
    content: followUp.content,
    result: followUp.result,
    followUpAt: toInputDate(followUp.followUpAt),
    nextFollowUpAt: toInputDate(followUp.nextFollowUpAt),
  };
}

/** 单个字段：标签 + 控件 + 错误提示 */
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
  refreshDetail = true,
  followUp,
  onSaved,
  onSavedAndNext,
}: FollowUpDialogProps): React.JSX.Element {
  const { t } = useI18n();
  const createFollowUp = useFollowUpStore((state) => state.createFollowUp);
  const updateFollowUp = useFollowUpStore((state) => state.updateFollowUp);
  const isEdit = Boolean(followUp);
  const [submitting, setSubmitting] = React.useState(false);
  const submission = React.useRef(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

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

  // 每次打开时初始化：编辑模式预填已有记录，新增模式用默认值（跟进时间 = 今天）
  React.useEffect(() => {
    if (open) {
      reset(followUp ? toFormValues(followUp) : { ...defaultFollowUpFormValues });
      setServerError(null);
    }
  }, [open, reset, followUp]);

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
    if (open && !submitting) void submit();
  }, open && !submitting);

  const fieldError = (name: keyof FollowUpFormValues): string | undefined => errors[name]?.message;

  const setQuickNextDate = (offsetDays: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    setValue('nextFollowUpAt', iso, { shouldValidate: true, shouldDirty: true });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="max-w-[540px] gap-0 rounded-2xl p-0" data-no-translate>
        <DialogHeader className="border-b border-border/80 bg-surface/50 px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-xs">
              <NotebookPen className="h-3.5 w-3.5" aria-hidden />
            </span>
            <span>{t(isEdit ? 'followup.edit' : 'followup.new')}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            {customerName ? t('account.boardFollowUpCustomer', { name: customerName })
              : t(isEdit ? 'followup.editHint' : 'followup.newHint')}
          </DialogDescription>
        </DialogHeader>

        <form
          className="contents"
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

            {/* 1-Click Channel Selector Pills */}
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

            {/* 1-Click Result Selector Chips */}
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

            {/* Compact 2-Column Dates + Quick Next-Date Shortcuts */}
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
                rows={3}
                className="min-h-[84px] resize-y text-sm leading-6"
                placeholder="简要记录本次沟通过程、客户反馈或下一步约定…"
                invalid={Boolean(errors.content)}
                {...register('content')}
              />
            </Field>
          </div>

          <DialogFooter className="bg-surface/40 px-5 py-3.5">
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
      </DialogContent>
    </Dialog>
  );
}
