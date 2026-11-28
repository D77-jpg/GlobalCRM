/**
 * 客户时间线
 * ------------------------------------------------------------------
 * 把客户的重要事件按时间倒序串成一条竖线，让销售一眼看清：
 *   之前发生过什么 · 最近一次联系是什么时候 · 下一步要做什么。
 * 事件来源（见后端 timeline.service）：
 *   created（建档）/ letter（开发信）/ followup（跟进）/ quotation（报价单）/
 *   status_changed（状态变化）/ followup_scheduled（跟进计划变更）。
 */
import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRightLeft,
  CalendarClock,
  Flag,
  Mail,
  MessageSquare,
  Eye,
  Link2,
  NotebookPen,
  Paperclip,
  ReceiptText,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState, InlineLoader } from '@/components/common/empty-state';
import { CustomerReplyMailButton } from '@/components/customers/customer-reply-mail-button';
import { CustomerStatusBadge, LetterStatusBadge, QuotationStatusBadge } from '@/components/common/status-badge';
import {
  FOLLOW_UP_METHOD_LABEL,
  FOLLOW_UP_RESULT_LABEL,
  MAIL_CHANNEL_LABEL,
  TIMELINE_EVENT_LABEL,
} from '@/constants';
import { formatDate, formatDateTime, formatMoney, getFollowUpState } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n';
import type { TimelineEvent, TimelineEventType } from '@/types';

export interface CustomerTimelineProps {
  customerId: string;
  items: TimelineEvent[];
  loading: boolean;
  lastContactAt?: string | Date | null;
  onViewLetter?: (letterId: string) => void;
}

/** 每种事件的图标 + 主色，做「明显但简洁」的区分 */
const EVENT_VISUAL: Record<TimelineEventType, { icon: React.ReactNode; dotClass: string }> = {
  channel_message: { icon: <MessageSquare className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-primary text-primary-foreground' },
  mail_received: { icon: <Mail className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-primary text-primary-foreground' },
  mail_opened: { icon: <Eye className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-blue-500 text-white' },
  mail_clicked: { icon: <Link2 className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-cyan-600 text-white' },
  created: { icon: <UserPlus className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-slate-400 text-white' },
  letter: { icon: <Mail className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-blue-500 text-white' },
  followup: { icon: <NotebookPen className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-emerald-500 text-white' },
  quotation: { icon: <ReceiptText className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-teal-600 text-white' },
  status_changed: { icon: <RefreshCw className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-violet-500 text-white' },
  followup_scheduled: { icon: <CalendarClock className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-amber-500 text-white' },
  owner_changed: { icon: <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden />, dotClass: 'bg-sky-600 text-white' },
};

/** 下一次跟进计划的时间文案（逾期红 / 今天琥珀 / 未来常规 / 清除） */
function scheduledText(value?: string | Date | null): { text: string; className: string } {
  if (!value) return { text: '已清除下一次跟进时间', className: 'text-muted-foreground' };
  const state = getFollowUpState(value);
  const date = formatDate(value);
  if (state === 'overdue') return { text: `下一次跟进调整为 ${date}（已逾期）`, className: 'text-destructive' };
  if (state === 'today') return { text: `下一次跟进调整为 ${date}（今天）`, className: 'text-amber-600 dark:text-amber-400' };
  return { text: `下一次跟进调整为 ${date}`, className: 'text-muted-foreground' };
}

/** 单个事件的正文描述 */
function EventBody({
  event,
  customerId,
  onViewLetter,
}: {
  event: TimelineEvent;
  customerId: string;
  onViewLetter?: (letterId: string) => void;
}): React.JSX.Element | null {
  const { t } = useI18n();
  switch (event.type) {
    case 'channel_message': {
      const message = event.channelMessage;
      if (!message) return null;
      return <div className="space-y-1 text-sm">
        <p className="break-words">{message.text}</p>
        <Link className="text-xs text-primary underline" to={`/channels?conversation=${message.conversationId}`}>
          {t('channels.openConversation')}{message.attachmentCount > 0 && ` · ${t('channels.attachmentCount', { count: message.attachmentCount })}`}
        </Link>
      </div>;
    }
    case 'mail_received': {
      const mail = event.mail;
      if (!mail) return null;
      return (
        <div className="mt-1 flex flex-wrap items-center gap-2 rounded-md bg-muted/35 px-2 py-1.5">
          <span className="text-sm font-medium">{mail.subject || '（无主题）'}</span>
          <span className="text-xs text-muted-foreground">{mail.from}</span>
          {mail.attachmentCount && mail.attachmentCount > 0 ? (
            <Badge variant="outline" className="gap-1 text-[11px]">
              <Paperclip className="h-3 w-3" aria-hidden />
              {mail.attachmentCount} 个附件
            </Badge>
          ) : null}
          <CustomerReplyMailButton
            customerId={customerId}
            status="replied"
            mailId={mail.id}
            label="查看来信与附件"
            attachmentCount={mail.attachmentCount}
          />
          <a className="text-xs text-muted-foreground underline-offset-2 hover:text-primary hover:underline" href={`/mail?id=${mail.id}`}>
            去邮件中心
          </a>
        </div>
      );
    }
    case 'mail_opened':
    case 'mail_clicked': {
      const interaction = event.interaction;
      if (!interaction) return null;
      return <div className="mt-1 space-y-1 text-sm">
        <a className="font-medium text-primary underline underline-offset-2" href={`/mail?id=${interaction.letterId}&direction=outbound`}>{interaction.subject || '（无主题）'}</a>
        <p className="text-xs text-muted-foreground">累计 {interaction.count} 次{interaction.lastAt ? ` · 最近 ${formatDateTime(interaction.lastAt)}` : ''}</p>
        {interaction.url ? <p className="max-w-xl truncate text-xs text-muted-foreground" title={interaction.url}>{interaction.url}</p> : null}
      </div>;
    }
    case 'letter': {
      const letter = event.letter;
      if (!letter) return null;
      return (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{letter.subject || '（无主题）'}</span>
          <LetterStatusBadge status={letter.status} />
          <span className="text-xs text-muted-foreground">
            {MAIL_CHANNEL_LABEL[letter.channel] ?? letter.channel}
          </span>
          {onViewLetter ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-primary"
              onClick={() => onViewLetter(letter.id)}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden />
              查看开发信
            </Button>
          ) : null}
        </div>
      );
    }
    case 'followup': {
      const followUp = event.followUp;
      if (!followUp) return null;
      return (
        <div className="mt-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{FOLLOW_UP_METHOD_LABEL[followUp.method] ?? followUp.method}</Badge>
            <Badge variant="secondary">{FOLLOW_UP_RESULT_LABEL[followUp.result] ?? followUp.result}</Badge>
            {followUp.nextFollowUpAt ? (
              <span className="text-xs text-muted-foreground">
                下次跟进 {formatDate(followUp.nextFollowUpAt)}
              </span>
            ) : null}
          </div>
          <p className="line-clamp-3 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
            {followUp.content}
          </p>
        </div>
      );
    }
    case 'quotation': {
      const quotation = event.quotation;
      if (!quotation) return null;
      return (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{quotation.title || '（无标题）'}</span>
          <QuotationStatusBadge status={quotation.status} />
          <span className="text-xs text-muted-foreground">
            {quotation.quotationNo} · {formatMoney(quotation.totalAmount, quotation.currency)}
          </span>
        </div>
      );
    }
    case 'status_changed': {
      const change = event.statusChange;
      return (
        <div className="mt-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {change?.from ? <CustomerStatusBadge status={change.from} showDot={false} /> : <span className="text-muted-foreground">（原状态）</span>}
            <span className="text-muted-foreground">→</span>
            {change?.to ? (
              <CustomerStatusBadge status={change.to} showDot={false} />
            ) : (
              <span className="text-muted-foreground">（新状态）</span>
            )}
          </div>
          {change?.replyMail ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted/35 px-2 py-1.5">
              <span className="text-xs text-muted-foreground">
                客户回复 · 对应{change.replyMail.sourceLabel}
              </span>
              <CustomerReplyMailButton
                customerId={customerId}
                status="replied"
                mailId={change.replyMail.id}
                sourceLabel={change.replyMail.sourceLabel}
                attachmentCount={change.replyMail.attachmentCount}
                label="查看这封回复"
              />
            </div>
          ) : null}
        </div>
      );
    }
    case 'followup_scheduled': {
      const hint = scheduledText(event.nextFollowUpAt);
      return <p className={cn('mt-1 text-sm', hint.className)}>{hint.text}</p>;
    }
    case 'owner_changed': {
      const change = event.ownerChange;
      if (!change) return null;
      return (
        <div className="mt-1 space-y-1 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span>{change.fromOwnerName || '未分配'}</span>
            <span className="text-muted-foreground">→</span>
            <span className="font-medium">{change.toOwnerName || '未命名业务员'}</span>
          </div>
          {change.note ? <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{change.note}</p> : null}
        </div>
      );
    }
    default:
      return null;
  }
}

export function CustomerTimeline({ customerId, items, loading, lastContactAt, onViewLetter }: CustomerTimelineProps): React.JSX.Element {
  if (loading && items.length === 0) {
    return <InlineLoader label="正在加载客户动态…" />;
  }

  if (items.length === 0) {
    return <EmptyState title="暂无客户动态" description="客户的建档、开发信、跟进与状态变化都会汇总到这里。" />;
  }

  return (
    <div>
      {lastContactAt ? (
        <p className="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Flag className="h-3.5 w-3.5" aria-hidden />
          最近一次联系：{formatDateTime(lastContactAt)}
        </p>
      ) : null}

      <ol className="relative space-y-4 border-l border-border pl-5">
        {items.map((event) => {
          const visual = EVENT_VISUAL[event.type] ?? EVENT_VISUAL.created;
          return (
            <li key={event.id} className="relative">
              <span
                className={cn(
                  'absolute -left-[27px] flex h-5 w-5 items-center justify-center rounded-full ring-4 ring-background',
                  visual.dotClass,
                )}
                aria-hidden
              >
                {visual.icon}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{TIMELINE_EVENT_LABEL[event.type] ?? event.type}</span>
                <span className="text-xs text-muted-foreground">{formatDateTime(event.at)}</span>
              </div>
              <EventBody event={event} customerId={customerId} onViewLetter={onViewLetter} />
            </li>
          );
        })}
      </ol>
    </div>
  );
}
