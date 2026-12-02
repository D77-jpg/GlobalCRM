import * as React from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  ExternalLink,
  Globe,
  History,
  Loader2,
  Mail,
  MessageSquare,
  NotebookPen,
  Phone,
  PlayCircle,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { CountryFlag } from '@/components/common/country-flag';
import { CustomerStatusBadge } from '@/components/common/status-badge';
import {
  customerDetailPath,
  FOLLOW_UP_METHOD_LABEL,
  FOLLOW_UP_RESULT_LABEL,
  LETTER_STATUS_LABEL,
  ROUTES,
} from '@/constants';
import { useI18n } from '@/i18n';
import { countryInfo } from '@/lib/country';
import { formatShortDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { CustomerStatus } from '@/types';
import type {
  SalesWorkAnalysisSnapshot,
  SalesWorkCheck,
  SalesWorkDetail,
  SalesWorkStatus,
} from '@/types/sales-work';

export type BattleDraft = {
  expectedVersion: number;
  note: string;
  checks: SalesWorkCheck[];
  nextAction: string;
  nextDay: string;
  analysisId?: string;
};

const CHECKS: SalesWorkCheck[] = ['profile', 'signals', 'fit', 'approach'];

const COUNTRY_TZ_FALLBACK: Record<string, string> = {
  US: 'America/New_York',
  CA: 'America/Toronto',
  GB: 'Europe/London',
  IE: 'Europe/Dublin',
  DE: 'Europe/Berlin',
  FR: 'Europe/Paris',
  IT: 'Europe/Rome',
  ES: 'Europe/Madrid',
  NL: 'Europe/Amsterdam',
  BE: 'Europe/Brussels',
  CH: 'Europe/Zurich',
  AT: 'Europe/Vienna',
  SE: 'Europe/Stockholm',
  NO: 'Europe/Oslo',
  DK: 'Europe/Copenhagen',
  FI: 'Europe/Helsinki',
  PL: 'Europe/Warsaw',
  JP: 'Asia/Tokyo',
  KR: 'Asia/Seoul',
  AU: 'Australia/Sydney',
  NZ: 'Pacific/Auckland',
  SG: 'Asia/Singapore',
  AE: 'Asia/Dubai',
  CN: 'Asia/Shanghai',
};

function safeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.toString();
    return null;
  } catch {
    return null;
  }
}

function buyerLocalClock(timezone?: string, country?: string): { time: string; working: boolean } | null {
  const code = countryInfo(country)?.code;
  const tz = timezone?.trim() || (code ? COUNTRY_TZ_FALLBACK[code] : undefined);
  if (!tz) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return {
      time: `${String(hh).padStart(2, '0')}:${mm}`,
      working: hh >= 9 && hh < 18,
    };
  } catch {
    return null;
  }
}

function addDays(baseDay: string, offset: number): string {
  const baseMs = baseDay ? Date.parse(`${baseDay}T00:00:00Z`) : Date.now();
  return new Date(baseMs + offset * 86_400_000).toISOString().slice(0, 10);
}

function nextMonday(baseDay: string): string {
  const baseMs = baseDay ? Date.parse(`${baseDay}T00:00:00Z`) : Date.now();
  const d = new Date(baseMs);
  const dow = d.getUTCDay();
  const delta = dow === 0 ? 1 : 8 - dow;
  return new Date(baseMs + delta * 86_400_000).toISOString().slice(0, 10);
}

export function WorkStatusBadge({ status }: { status: SalesWorkStatus }): React.JSX.Element {
  const { t } = useI18n();
  const Icon = status === 'completed' ? CheckCircle2 : status === 'in_progress' ? PlayCircle : Clock3;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
        status === 'completed'
          ? 'border-status-developed/20 bg-status-developed/10 text-status-developed'
          : status === 'in_progress'
            ? 'border-amber-500/20 bg-amber-500/10 text-amber-800 dark:text-amber-300'
            : 'border-border bg-surface text-muted-foreground',
      )}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {t(status === 'completed' ? 'daily.completed' : status === 'in_progress' ? 'daily.inProgress' : 'daily.pending')}
    </span>
  );
}

export interface DailyBattleCardProps {
  info: SalesWorkDetail;
  draft: BattleDraft;
  cardNumber: number;
  totalCards: number;
  today: string;
  hasUnsavedDraft: boolean;
  busy: boolean;
  actionError: string;
  notice: string;
  aiState?: { loading: boolean; result?: SalesWorkAnalysisSnapshot; error?: string };
  onEdit: (patch: Partial<BattleDraft>) => void;
  onSave: (action: 'save' | 'complete' | 'defer', override?: { nextDay?: string; note?: string; advanceNext?: boolean }) => Promise<void>;
  onRunAi: () => Promise<void>;
  onOpenEvidence: (analysisId: string, customerId: string) => void;
  onOpenLetterDialog: (useAiDraft: boolean) => void;
  onOpenFollowUpDialog: () => void;
}

export function DailyBattleCard({
  info,
  draft,
  cardNumber,
  totalCards,
  today,
  hasUnsavedDraft,
  busy,
  actionError,
  notice,
  aiState,
  onEdit,
  onSave,
  onRunAi,
  onOpenEvidence,
  onOpenLetterDialog,
  onOpenFollowUpDialog,
}: DailyBattleCardProps): React.JSX.Element {
  const { t } = useI18n();
  const [rightTab, setRightTab] = React.useState<'intel' | 'draft'>('intel');
  const [showAltContacts, setShowAltContacts] = React.useState(false);

  React.useEffect(() => {
    setRightTab('intel');
    setShowAltContacts(false);
  }, [info.task.id]);

  const customer = info.customer;
  const activeAnalysis: SalesWorkAnalysisSnapshot | null = aiState?.result ?? customer.latestAnalysis ?? null;
  const websiteHref = safeExternalUrl(customer.website);
  const linkedinHref = safeExternalUrl(customer.linkedin);
  const localClock = buyerLocalClock(customer.timezone, customer.country);
  const countryEntry = countryInfo(customer.country);
  const isCompleted = info.task.status === 'completed';

  const copyText = (text: string, label?: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => toast.success(label ? `${t('battleCard.copied')}：${label}` : t('battleCard.copied')),
      () => toast.error('复制失败'),
    );
  };

  const timelineItems = React.useMemo(() => {
    const letters = (customer.recentLetters ?? []).map((l) => ({
      id: `l-${l.id}`,
      at: new Date(l.at).getTime(),
      timeLabel: formatShortDateTime(l.at),
      kind: l.isAutomation ? ('auto' as const) : ('manual' as const),
      text: `${l.isAutomation ? '自动开发' : '人工开发信'}${l.step ? ` · ${t('daily.step', { step: l.step })}` : ''} · ${LETTER_STATUS_LABEL[l.status as keyof typeof LETTER_STATUS_LABEL] ?? l.status}${l.subject ? ` — ${l.subject}` : ''}`,
      mock: l.channel === 'mock',
    }));
    const followUps = (customer.recentFollowUps ?? []).map((f) => ({
      id: `f-${f.id}`,
      at: new Date(f.followUpAt).getTime(),
      timeLabel: formatShortDateTime(f.followUpAt),
      kind: 'followup' as const,
      text: `${FOLLOW_UP_METHOD_LABEL[f.method as keyof typeof FOLLOW_UP_METHOD_LABEL] ?? f.method} · ${FOLLOW_UP_RESULT_LABEL[f.result as keyof typeof FOLLOW_UP_RESULT_LABEL] ?? f.result} — ${f.content}`,
      mock: false,
    }));
    return [...letters, ...followUps].sort((a, b) => b.at - a.at).slice(0, 5);
  }, [customer.recentLetters, customer.recentFollowUps, t]);

  const insertAiIntoNotes = () => {
    if (!activeAnalysis) return;
    const sections = [
      activeAnalysis.facts.length ? [t('daily.facts'), ...activeAnalysis.facts.map((f) => `• ${f.text}`)].join('\n') : '',
      activeAnalysis.gaps.length ? [t('daily.gaps'), ...activeAnalysis.gaps.map((g) => `• ${g.text}`)].join('\n') : '',
      activeAnalysis.recommendations.length
        ? [t('daily.recommendations'), ...activeAnalysis.recommendations.map((r) => `• ${r.text}`)].join('\n')
        : '',
    ].filter(Boolean);
    const merged = (draft.note ? `${draft.note}\n\n` : '') + sections.join('\n');
    if (merged.length > 5000) {
      toast.error(t('daily.notesTooLong'));
      return;
    }
    onEdit({ note: merged, analysisId: activeAnalysis.id });
    toast.success(t('battleCard.insertPitch'));
  };

  const quickDefer = (targetDay: string, label: string) => {
    const noteText = draft.note.trim() || `快捷延后至 ${targetDay}（${label}）继续人工精准开发。`;
    void onSave('defer', { nextDay: targetDay, note: noteText, advanceNext: true });
  };

  const copyBriefSummary = () => {
    const lines = [
      `${customer.company || customer.name}${customer.name && customer.company ? ` (${customer.name})` : ''}`,
      customer.email ? `Email: ${customer.email}` : '',
      customer.website ? `Web: ${customer.website}` : '',
      activeAnalysis?.recommendations?.[0]?.text ? `Pitch: ${activeAnalysis.recommendations[0].text}` : '',
    ].filter(Boolean);
    copyText(lines.join('\n'));
  };

  const quotationsCount = customer.quotations?.length ?? 0;

  return (
    <div className="grid min-w-0 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]" data-testid="daily-battle-card-body">
      {/* LEFT WING: Deep Buyer Dossier & Commercial Intel */}
      <div className="flex min-w-0 flex-col gap-3.5 border-b border-border/80 bg-surface/35 p-4 sm:p-5 lg:border-b-0 lg:border-r">
        {/* Hero Buyer Identity */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center rounded-full bg-foreground px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-background">
                  {t('battleCard.cardIndex', { index: String(cardNumber).padStart(2, '0'), total: totalCards })}
                </span>
                {customer.grade ? (
                  <span className="inline-flex items-center rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                    {customer.grade}
                  </span>
                ) : null}
                <CustomerStatusBadge status={(customer.status || 'pending') as CustomerStatus} />
                <WorkStatusBadge status={info.task.status} />
                {countryEntry || customer.country || localClock ? (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium',
                      localClock?.working
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <CountryFlag value={customer.country} />
                    <span>{countryEntry?.name || customer.country || ''}</span>
                    {localClock ? (
                      <>
                        <span>·</span>
                        <span className="tabular-nums">{t('battleCard.localTime', { time: localClock.time })}</span>
                        {localClock.working ? <span>({t('battleCard.workingHours')})</span> : null}
                      </>
                    ) : null}
                  </span>
                ) : null}
              </div>

              <h2 className="break-words text-lg font-semibold tracking-tight text-foreground">
                {customer.company || customer.name}
              </h2>
              <p className="text-xs text-muted-foreground">
                <strong className="font-medium text-foreground/90">{customer.name}</strong>
                {customer.title ? ` · ${customer.title}` : ''}
                {customer.industry ? ` · ${customer.industry}` : ''}
              </p>
            </div>

            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link to={customerDetailPath(info.task.customerId)}>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                {t('daily.customer')}
              </Link>
            </Button>
          </div>

          {/* Why Today Banner */}
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-xs leading-5 text-amber-950 dark:text-amber-200">
            <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
            <div className="min-w-0">
              <strong className="font-semibold">{t('battleCard.whyToday')}：</strong>
              <span>
                {info.task.sourceKind === 'automation'
                  ? t('daily.sourceReason')
                  : info.task.reason}
              </span>
            </div>
          </div>

          {info.task.reviewRequired ? (
            <p role="status" className="rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-xs leading-5 text-rose-800 dark:text-rose-200">
              <strong>{t('daily.review')}</strong> · {t('daily.reviewHint')}
            </p>
          ) : null}
        </div>

        {/* Multi-Channel Reachability Chips */}
        <div>
          <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">{t('battleCard.reachTitle')}</p>
          <div className="flex flex-wrap gap-1.5">
            {customer.email ? (
              <button
                type="button"
                onClick={() => copyText(customer.email!, customer.email)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-foreground transition-colors hover:border-foreground/40"
              >
                <Mail className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden />
                <span className="max-w-52 truncate">{customer.email}</span>
                <Copy className="h-3 w-3 text-muted-foreground" aria-hidden />
              </button>
            ) : (
              <Link
                to={customerDetailPath(info.task.customerId)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-500/15 dark:text-amber-300"
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                <span>{t('battleCard.missingEmail')}</span>
              </Link>
            )}

            {websiteHref ? (
              <a
                href={websiteHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-foreground transition-colors hover:border-foreground/40"
              >
                <Globe className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden />
                <span className="max-w-44 truncate">{customer.website.replace(/^https?:\/\//i, '')}</span>
                <ExternalLink className="h-3 w-3 text-muted-foreground" aria-hidden />
              </a>
            ) : null}

            {customer.phone ? (
              <button
                type="button"
                onClick={() => copyText(customer.phone!, customer.phone)}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-foreground hover:border-foreground/40"
              >
                <Phone className="h-3 w-3 text-muted-foreground" aria-hidden />
                <span>{customer.phone}</span>
              </button>
            ) : null}

            {customer.whatsapp ? (
              <button
                type="button"
                onClick={() => copyText(customer.whatsapp!, 'WhatsApp')}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-foreground hover:border-foreground/40"
              >
                <MessageSquare className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden />
                <span>WhatsApp</span>
              </button>
            ) : null}

            {linkedinHref ? (
              <a
                href={linkedinHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-foreground hover:border-foreground/40"
              >
                <span>LinkedIn ↗</span>
              </a>
            ) : null}

            {customer.alternateContacts && customer.alternateContacts.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowAltContacts((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground hover:border-foreground/40 hover:text-foreground"
              >
                <Users className="h-3 w-3" aria-hidden />
                <span>{t('battleCard.altContacts', { count: customer.alternateContacts.length })}</span>
              </button>
            ) : null}
          </div>

          {showAltContacts && customer.alternateContacts?.length ? (
            <ul className="mt-2 space-y-1 rounded-lg border border-border/80 bg-card p-2 text-xs">
              {customer.alternateContacts.map((alt) => (
                <li key={alt.email} className="flex items-center justify-between gap-2">
                  <span className="truncate text-muted-foreground">
                    <strong className="font-medium text-foreground">{alt.name || alt.email}</strong>
                    {alt.title ? ` · ${alt.title}` : ''} ({alt.email})
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(alt.email, alt.email)}
                    className="shrink-0 text-[11px] font-medium text-primary hover:underline"
                  >
                    复制
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {/* Procurement & Commercial Specs 2x2 Hairline Box */}
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between gap-2 border-b border-border/75 bg-surface/60 px-3 py-1.5 text-[11px] font-semibold text-muted-foreground">
            <span>{t('battleCard.specsTitle')}</span>
            {quotationsCount > 0 ? (
              <Link
                to={`${ROUTES.quotations}?customerId=${customer.id}`}
                className="font-semibold text-primary hover:underline"
              >
                {t('battleCard.quotesCount', { count: quotationsCount })} →
              </Link>
            ) : (
              <span>{t('battleCard.noQuotes')}</span>
            )}
          </div>
          <div className="grid grid-cols-2 divide-x divide-y divide-border/60 text-xs">
            <div className="p-2.5">
              <p className="text-[10.5px] text-muted-foreground">{t('battleCard.specProducts')}</p>
              <p className="mt-0.5 break-words font-medium text-foreground">
                {customer.interestedProducts || t('battleCard.unfilled')}
              </p>
            </div>
            <div className="p-2.5">
              <p className="text-[10.5px] text-muted-foreground">{t('battleCard.specQty')}</p>
              <p className="mt-0.5 break-words font-medium text-foreground">
                {customer.expectedQuantity || t('battleCard.unfilled')}
              </p>
            </div>
            <div className="p-2.5">
              <p className="text-[10.5px] text-muted-foreground">{t('battleCard.specMoq')}</p>
              <p className="mt-0.5 break-words font-medium text-foreground">
                {customer.moq || t('battleCard.unfilled')}
              </p>
            </div>
            <div className="p-2.5">
              <p className="text-[10.5px] text-muted-foreground">{t('battleCard.specTargetPrice')}</p>
              <p className="mt-0.5 break-words font-medium text-foreground">
                {[customer.targetPrice, customer.requirementNotes].filter(Boolean).join(' · ') || t('battleCard.unfilled')}
              </p>
            </div>
          </div>
        </div>

        {/* Auto-Outreach x History Dual Timeline */}
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between gap-2 border-b border-border/75 bg-surface/60 px-3 py-1.5 text-[11px] font-semibold text-muted-foreground">
            <span>{t('battleCard.timelineTitle')}</span>
            <span className="tabular-nums">{timelineItems.length}</span>
          </div>
          <div className="p-3">
            {timelineItems.length ? (
              <ul className="space-y-2 text-xs">
                {timelineItems.map((item) => (
                  <li key={item.id} className="flex items-start gap-2 border-b border-dashed border-border/60 pb-2 last:border-b-0 last:pb-0">
                    <span
                      className={cn(
                        'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                        item.kind === 'auto'
                          ? 'bg-indigo-500'
                          : item.kind === 'manual'
                            ? 'bg-sky-500'
                            : 'bg-emerald-500',
                      )}
                      aria-hidden
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
                        <span className="tabular-nums">{item.timeLabel}</span>
                        {item.mock ? (
                          <span className="rounded border border-amber-500/25 bg-amber-500/5 px-1 text-amber-800 dark:text-amber-300">
                            {t('daily.mock')}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 break-words leading-5 text-foreground/90">{item.text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">{t('battleCard.timelineEmpty')}</p>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT WING: AI Strategy -> Direct Outreach -> Fast Closeout */}
      <div className="flex min-w-0 flex-col gap-3.5 bg-card p-4 sm:p-5" data-testid="daily-detail-body">
        {actionError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{actionError}</p> : null}
        {notice ? (
          <p role="status" className="flex items-center gap-1.5 rounded-lg border border-status-developed/25 bg-status-developed/10 px-3 py-2 text-xs text-status-developed">
            <Check className="h-3.5 w-3.5" aria-hidden />
            {notice}
          </p>
        ) : null}

        {/* AI Intel / Pre-Draft Tabs */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setRightTab('intel')}
                className={cn(
                  '-mb-px border-b-2 pb-2 text-xs font-semibold transition-colors',
                  rightTab === 'intel'
                    ? 'border-foreground text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                <Sparkles className="mr-1 inline h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden />
                {t('battleCard.tabIntel')}
              </button>
              <button
                type="button"
                onClick={() => setRightTab('draft')}
                className={cn(
                  '-mb-px border-b-2 pb-2 text-xs font-semibold transition-colors',
                  rightTab === 'draft'
                    ? 'border-foreground text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                <Mail className="mr-1 inline h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                {t('battleCard.tabDraft')}
              </button>
            </div>

            <Button
              variant="outline"
              size="sm"
              className="mb-1.5 h-7 px-2.5 text-xs"
              loading={aiState?.loading}
              disabled={isCompleted}
              onClick={() => void onRunAi()}
            >
              {!aiState?.loading ? <Sparkles className="h-3 w-3" aria-hidden /> : null}
              {t('daily.ai')}
            </Button>
          </div>

          <div className="pt-3">
            {aiState?.loading ? (
              <p role="status" className="flex items-center gap-2 rounded-lg border border-border bg-surface p-3 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                {t('daily.aiRunning')}
              </p>
            ) : aiState?.error ? (
              <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                {aiState.error}
              </p>
            ) : rightTab === 'intel' ? (
              activeAnalysis ? (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="rounded-lg border border-border/80 bg-surface/50 p-2.5">
                    <p className="mb-1 text-[11px] font-semibold text-foreground">{t('battleCard.factsTitle')}</p>
                    <ul className="space-y-1 text-xs leading-5 text-muted-foreground">
                      {activeAnalysis.facts.slice(0, 3).map((f, i) => (
                        <li key={i}>• {f.text}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg border border-border/80 bg-surface/50 p-2.5">
                    <p className="mb-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">{t('battleCard.gapsTitle')}</p>
                    <ul className="space-y-1 text-xs leading-5 text-muted-foreground">
                      {(activeAnalysis.gaps.length ? activeAnalysis.gaps.slice(0, 3) : [{ text: '暂无明显缺口' }]).map((g, i) => (
                        <li key={i}>• {g.text}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/[0.04] p-2.5 sm:col-span-2">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold text-indigo-800 dark:text-indigo-300">{t('battleCard.pitchTitle')}</p>
                      <div className="flex items-center gap-1.5">
                        {!isCompleted ? (
                          <button
                            type="button"
                            onClick={insertAiIntoNotes}
                            className="text-[11px] font-medium text-indigo-700 hover:underline dark:text-indigo-300"
                          >
                            {t('battleCard.insertPitch')}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onOpenEvidence(activeAnalysis.id, info.task.customerId)}
                          className="text-[11px] text-muted-foreground hover:text-foreground hover:underline"
                        >
                          {t('daily.evidence')}
                        </button>
                      </div>
                    </div>
                    <ul className="space-y-1 text-xs leading-5 text-foreground/90">
                      {activeAnalysis.recommendations.slice(0, 3).map((r, i) => (
                        <li key={i}>• {r.text}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-surface/45 px-3.5 py-3">
                  <p className="max-w-md text-xs leading-5 text-muted-foreground">{t('battleCard.noAnalysisHint')}</p>
                  {!isCompleted ? (
                    <Button variant="outline" size="sm" onClick={() => void onRunAi()}>
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden />
                      {t('battleCard.runAiCta')}
                    </Button>
                  ) : null}
                </div>
              )
            ) : activeAnalysis?.emailDraft ? (
              <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/[0.03] p-3 text-xs">
                <p className="border-b border-border/70 pb-1.5 font-semibold text-foreground">
                  {activeAnalysis.emailDraft.subject}
                </p>
                <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap leading-5 text-muted-foreground">
                  {activeAnalysis.emailDraft.bodyText}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => onOpenLetterDialog(true)}>
                    <Mail className="h-3.5 w-3.5" aria-hidden />
                    {t('battleCard.openDraftDialog')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => copyText(`${activeAnalysis.emailDraft!.subject}\n\n${activeAnalysis.emailDraft!.bodyText}`)}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                    复制正文
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-surface/45 px-3.5 py-3">
                <p className="max-w-md text-xs leading-5 text-muted-foreground">{t('battleCard.noDraftHint')}</p>
                <Button variant="outline" size="sm" onClick={() => onOpenLetterDialog(false)}>
                  <Mail className="h-3.5 w-3.5" aria-hidden />
                  {t('battleCard.draftEmail')}
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Direct Outreach Actions + Compact 4-Check Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border/80 bg-surface/45 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" className="h-8 text-xs" onClick={() => onOpenLetterDialog(Boolean(activeAnalysis?.emailDraft))} data-testid="battle-card-draft-email">
              <Mail className="h-3.5 w-3.5" aria-hidden />
              {t('battleCard.draftEmail')}
            </Button>
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onOpenFollowUpDialog}>
              <NotebookPen className="h-3.5 w-3.5" aria-hidden />
              {t('battleCard.logFollowUp')}
            </Button>
            <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={copyBriefSummary}>
              <Copy className="h-3.5 w-3.5" aria-hidden />
              {t('battleCard.copyBrief')}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('daily.doToday')}>
            {CHECKS.map((check) => {
              const checked = draft.checks.includes(check);
              return (
                <button
                  key={check}
                  type="button"
                  disabled={busy || isCompleted}
                  aria-pressed={checked}
                  onClick={() =>
                    onEdit({
                      checks: checked ? draft.checks.filter((c) => c !== check) : [...draft.checks, check],
                    })
                  }
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50',
                    checked
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span>{checked ? '✓' : '+'}</span>
                  <span>{t(`daily.${check}`).slice(0, 6)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Fast Closeout: Outcome Presets + Notes + Next Action + Quick Defer */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="work-notes" className="text-xs font-semibold text-foreground">
              {t('daily.notes')}
            </label>
            {!isCompleted ? (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-muted-foreground">{t('battleCard.quickDefer')}：</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => quickDefer(addDays(today, 1), t('battleCard.deferTomorrow'))}
                  className="rounded border border-dashed border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground hover:bg-card hover:text-foreground disabled:opacity-50"
                >
                  {t('battleCard.deferTomorrow')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => quickDefer(addDays(today, 3), t('battleCard.defer3d'))}
                  className="rounded border border-dashed border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground hover:bg-card hover:text-foreground disabled:opacity-50"
                >
                  {t('battleCard.defer3d')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => quickDefer(nextMonday(today), t('battleCard.deferNextMon'))}
                  className="rounded border border-dashed border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground hover:bg-card hover:text-foreground disabled:opacity-50"
                >
                  {t('battleCard.deferNextMon')}
                </button>
              </div>
            ) : null}
          </div>

          {!isCompleted ? (
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['battleCard.presetDraftedLabel', 'battleCard.presetDrafted'],
                  ['battleCard.presetSocialLabel', 'battleCard.presetSocial'],
                  ['battleCard.presetQuoteLabel', 'battleCard.presetQuote'],
                  ['battleCard.presetNoEmailLabel', 'battleCard.presetNoEmail'],
                ] as const
              ).map(([labelKey, textKey]) => (
                <button
                  key={labelKey}
                  type="button"
                  disabled={busy}
                  onClick={() => onEdit({ note: draft.note ? `${draft.note}\n${t(textKey)}` : t(textKey) })}
                  className="rounded-md border border-dashed border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground/50 hover:bg-card hover:text-foreground"
                >
                  {t(labelKey)}
                </button>
              ))}
            </div>
          ) : null}

          <Textarea
            id="work-notes"
            className="min-h-24 bg-surface/40 text-sm leading-6 focus:bg-card"
            maxLength={5000}
            disabled={busy || isCompleted}
            value={draft.note}
            placeholder={t('daily.notesHint')}
            onChange={(event) => onEdit({ note: event.target.value })}
          />

          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_168px]">
            <div>
              <label className="sr-only" htmlFor="work-next-action">{t('daily.nextAction')}</label>
              <Input
                id="work-next-action"
                className="h-9 text-xs"
                maxLength={1000}
                disabled={busy || isCompleted}
                value={draft.nextAction}
                placeholder={t('daily.nextAction')}
                onChange={(event) => onEdit({ nextAction: event.target.value })}
              />
            </div>
            <div>
              <label htmlFor="work-next-day" className="sr-only">{t('daily.nextDay')}</label>
              <Input
                id="work-next-day"
                type="date"
                className="h-9 w-full text-xs"
                disabled={busy || isCompleted}
                value={draft.nextDay}
                onChange={(event) => onEdit({ nextDay: event.target.value })}
              />
            </div>
          </div>
        </div>

        {/* Sticky Closeout Footer */}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {!isCompleted ? (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void onSave('save')}>
                {t('daily.save')}
              </Button>
            ) : null}
            <span className="text-[11px] text-muted-foreground">
              {hasUnsavedDraft ? t('daily.unsaved') : t('daily.savedAt', { time: formatShortDateTime(info.task.updatedAt) })}
            </span>
          </div>

          {!isCompleted ? (
            <Button
              size="sm"
              loading={busy}
              data-testid="battle-card-complete-next"
              onClick={() => void onSave('complete', { advanceNext: true })}
            >
              <Check className="h-3.5 w-3.5" aria-hidden />
              {t('battleCard.completeNext')} →
            </Button>
          ) : null}
        </div>

        <details className="max-h-36 overflow-y-auto border-t border-border/60 pt-2">
          <summary className="flex min-h-7 cursor-pointer items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
            <History className="h-3.5 w-3.5" aria-hidden />
            {t('daily.taskHistory')} ({info.task.history?.length ?? 0})
          </summary>
          <ol className="mt-2 space-y-2 pb-1 text-xs leading-5 text-muted-foreground">
            {info.task.history?.map((entry, index) => (
              <li key={index}>
                <p>
                  {formatShortDateTime(entry.at)} ·{' '}
                  {t(
                    (
                      {
                        arranged: 'daily.arranged',
                        start: 'daily.start',
                        save: 'daily.saveEvent',
                        complete: 'daily.completeEvent',
                        defer: 'daily.deferEvent',
                      } as const
                    )[entry.action],
                  )}{' '}
                  · {entry.day}
                </p>
                {entry.note ? <p className="mt-0.5 whitespace-pre-wrap break-words">{entry.note}</p> : null}
              </li>
            ))}
          </ol>
        </details>
      </div>
    </div>
  );
}
