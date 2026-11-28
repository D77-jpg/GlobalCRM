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
import { NotebookPen, TriangleAlert } from 'lucide-react';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ApiClientError } from '@/lib/api';
import { toInputDate } from '@/lib/format';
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

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="max-w-xl" data-no-translate>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <NotebookPen className="h-4 w-4 text-primary" aria-hidden />
            {t(isEdit ? 'followup.edit' : 'followup.new')}
          </DialogTitle>
          <DialogDescription>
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
          <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1 py-1">
            {serverError ? (
              <Alert variant="destructive">
                <TriangleAlert aria-hidden />
                <AlertDescription>{serverError}</AlertDescription>
              </Alert>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('followup.method')} required htmlFor="fu-method" error={fieldError('method')}>
                <Select
                  value={methodValue}
                  onValueChange={(value) => setValue('method', value as FollowUpMethod, { shouldValidate: true })}
                >
                  <SelectTrigger id="fu-method" invalid={Boolean(errors.method)}>
                    <SelectValue placeholder={t('followup.method')} />
                  </SelectTrigger>
                  <SelectContent>
                    {FOLLOW_UP_METHOD_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {t(`followup.method.${option.value}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label={t('followup.result')} required htmlFor="fu-result" error={fieldError('result')}>
                <Select
                  value={resultValue}
                  onValueChange={(value) => setValue('result', value as FollowUpResult, { shouldValidate: true })}
                >
                  <SelectTrigger id="fu-result" invalid={Boolean(errors.result)}>
                    <SelectValue placeholder={t('followup.result')} />
                  </SelectTrigger>
                  <SelectContent>
                    {FOLLOW_UP_RESULT_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {t(`followup.result.${option.value}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label={t('followup.date')} htmlFor="fu-at" error={fieldError('followUpAt')} hint={t('followup.todayHint')}>
                <Input
                  id="fu-at"
                  type="date"
                  invalid={Boolean(errors.followUpAt)}
                  autoComplete="off"
                  {...register('followUpAt')}
                />
              </Field>

              <Field
                label={t('followup.nextDate')}
                htmlFor="fu-next"
                error={fieldError('nextFollowUpAt')}
                hint={t('followup.nextHint')}
              >
                <Input
                  id="fu-next"
                  type="date"
                  invalid={Boolean(errors.nextFollowUpAt)}
                  autoComplete="off"
                  {...register('nextFollowUpAt')}
                />
              </Field>

              <Field
                label={t('followup.content')}
                required
                htmlFor="fu-content"
                error={fieldError('content')}
                className="sm:col-span-2"
              >
                <Textarea
                  id="fu-content"
                  rows={4}
                  invalid={Boolean(errors.content)}
                  {...register('content')}
                />
              </Field>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={submitting}>
              {t(isEdit ? 'common.save' : 'followup.save')}
            </Button>
            {onSavedAndNext && <Button type="button" variant="outline" disabled={submitting} onClick={() => void submit(true)}>
              {t('account.boardSaveNext')}
            </Button>}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
