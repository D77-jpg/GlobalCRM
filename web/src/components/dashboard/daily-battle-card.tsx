import * as React from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  Box,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  ExternalLink,
  Globe,
  History,
  Layers,
  Loader2,
  Mail,
  NotebookPen,
  Package,
  Phone,
  PlayCircle,
  ReceiptText,
  Search,
  Sparkles,
  Tag,
  Target,
  UserCheck,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { LinkedInIcon, WhatsAppIcon } from '@/components/common/brand-icons';
import { CountryFlag } from '@/components/common/country-flag';
import {
  customerDetailPath,
  FOLLOW_UP_METHOD_LABEL,
  FOLLOW_UP_RESULT_LABEL,
  LETTER_STATUS_LABEL,
  ROUTES,
} from '@/constants';
import { useI18n } from '@/i18n';
import { apiPost, apiPut, toErrorMessage } from '@/lib/api';
import { countryInfo } from '@/lib/country';
import { formatShortDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type {
  SalesWorkAnalysisSnapshot,
  SalesWorkCheck,
  SalesWorkCoopMission,
  SalesWorkDetail,
  SalesWorkStatus,
} from '@/types/sales-work';

const DEAL_STAGES = ['初步接触', '需求确认', '报价方案', '样品测试', '合作谈判'] as const;

const CUSTOMER_STAGE_LABEL: Record<string, string> = {
  pending: '待开发',
  contacted: '初步接触',
  replied: '需求确认',
  interested: '需求确认',
  quoting: '报价方案',
  negotiating: '合作谈判',
  won: '已成交',
  lost: '暂未合作',
};

function resolveDealStageIndex(status: string, quotationsCount: number, lettersCount: number): number {
  if (status === 'won' || status === 'negotiating') return 4;
  if (status === 'quoting' || quotationsCount > 0) return 2;
  if (status === 'interested' || status === 'replied') return 1;
  if (status === 'contacted' || lettersCount > 0) return 1;
  return 0;
}

function formatPlannedDayLabel(plannedDay: string, today: string, localTime?: string): string {
  if (!plannedDay) return localTime ? `当地 ${localTime}` : '待安排';
  if (plannedDay === today) return localTime ? `今日 · ${localTime}` : '今日跟进';
  return plannedDay.slice(5);
}

export type BattleDraft = {
  expectedVersion: number;
  note: string;
  checks: SalesWorkCheck[];
  nextAction: string;
  nextDay: string;
  analysisId?: string;
};

const CHECKS: SalesWorkCheck[] = ['profile', 'signals', 'fit', 'approach'];

const MISSION_STYLE: Record<
  SalesWorkCoopMission,
  { pill: string; dot: string; box: string; accent: string; glow: string; glassPill: string }
> = {
  cross_channel: {
    pill: 'border-purple-500/30 bg-purple-500/10 text-purple-800 dark:text-purple-300',
    dot: 'bg-purple-500',
    box: 'border-purple-500/25 bg-purple-500/[0.04]',
    accent: 'text-purple-800 dark:text-purple-300',
    glow: 'rgba(139, 92, 246, 0.36)',
    glassPill: 'border-purple-400/45 bg-purple-500/20 text-purple-100',
  },
  gatekeeper: {
    pill: 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300',
    dot: 'bg-amber-500',
    box: 'border-amber-500/30 bg-amber-500/[0.04]',
    accent: 'text-amber-800 dark:text-amber-300',
    glow: 'rgba(245, 158, 11, 0.36)',
    glassPill: 'border-amber-400/45 bg-amber-500/20 text-amber-100',
  },
  closing: {
    pill: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
    dot: 'bg-emerald-500',
    box: 'border-emerald-500/25 bg-emerald-500/[0.04]',
    accent: 'text-emerald-800 dark:text-emerald-300',
    glow: 'rgba(16, 185, 129, 0.36)',
    glassPill: 'border-emerald-400/45 bg-emerald-500/20 text-emerald-100',
  },
  bespoke: {
    pill: 'border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-300',
    dot: 'bg-sky-500',
    box: 'border-sky-500/25 bg-sky-500/[0.04]',
    accent: 'text-sky-800 dark:text-sky-300',
    glow: 'rgba(14, 165, 233, 0.36)',
    glassPill: 'border-sky-400/45 bg-sky-500/20 text-sky-100',
  },
};

export function missionDotClass(mission?: SalesWorkCoopMission): string {
  return MISSION_STYLE[mission ?? 'bespoke'].dot;
}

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

function buildRescueScripts(params: {
  contactName: string;
  companyName: string;
  products: string;
  projectName: string;
}): { wa: string; li: string; phone: string } {
  const firstName = params.contactName.split(/\s+/)[0] || 'there';
  const company = params.companyName || 'your team';
  const topic = params.products ? `${params.products} options` : 'custom product options';
  const brand = params.projectName || 'our factory';
  return {
    wa: `Hi ${firstName}, quick note from ${brand} — I sent a brief email with ${topic} for ${company}. Just wanted to check if you are the right person for sourcing or if I should reach someone else on your team?`,
    li: `Hi ${firstName} — noticed ${company}'s focus on ${params.products || 'your category'}. Sent a short note to your inbox; happy to connect here if LinkedIn is easier!`,
    phone: `Hi ${firstName}, this is [Your Name] from ${brand}. I sent a short email regarding ${topic} for ${company} — just calling briefly to confirm whether sourcing goes through you or your purchasing colleague?`,
  };
}

export function WorkStatusBadge({
  status,
  surface = 'light',
}: {
  status: SalesWorkStatus;
  surface?: 'light' | 'dark';
}): React.JSX.Element {
  const { t } = useI18n();
  const Icon = status === 'completed' ? CheckCircle2 : status === 'in_progress' ? PlayCircle : Clock3;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
        surface === 'dark'
          ? status === 'completed'
            ? 'border-emerald-300/45 bg-emerald-400/20 text-emerald-100'
            : status === 'in_progress'
              ? 'border-amber-300/45 bg-amber-400/20 text-amber-100'
              : 'border-white/25 bg-white/12 text-slate-100'
          : status === 'completed'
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
  projectId?: string;
  projectName?: string;
  cardNumber: number;
  totalCards: number;
  canStep: boolean;
  upcomingCount: number;
  nextCompanyName?: string;
  onPrevCard: () => void;
  onNextCard: () => void;
  dock?: React.ReactNode;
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
  onCustomerUpdated: () => Promise<void>;
}

export function DailyBattleCard({
  info,
  draft,
  projectId,
  projectName,
  cardNumber,
  totalCards,
  canStep,
  upcomingCount,
  nextCompanyName,
  onPrevCard,
  onNextCard,
  dock,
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
  onCustomerUpdated,
}: DailyBattleCardProps): React.JSX.Element {
  const { t } = useI18n();
  const [rightTab, setRightTab] = React.useState<'toolkit' | 'intel' | 'draft'>('toolkit');
  const [scriptCh, setScriptCh] = React.useState<'wa' | 'li' | 'phone'>('wa');
  const [showAltContacts, setShowAltContacts] = React.useState(false);
  const [enrichName, setEnrichName] = React.useState('');
  const [enrichTitle, setEnrichTitle] = React.useState('');
  const [enrichEmail, setEnrichEmail] = React.useState('');
  const [enrichSocial, setEnrichSocial] = React.useState('');
  const [savingContact, setSavingContact] = React.useState(false);
  const [lookingUpContact, setLookingUpContact] = React.useState(false);
  const [backdropFailed, setBackdropFailed] = React.useState(false);

  React.useEffect(() => {
    setRightTab('toolkit');
    setScriptCh('wa');
    setShowAltContacts(false);
    setEnrichName('');
    setEnrichTitle('');
    setEnrichEmail('');
    setEnrichSocial('');
    setBackdropFailed(false);
  }, [info.task.id]);

  const customer = info.customer;
  const mission: SalesWorkCoopMission = customer.mission ?? 'bespoke';
  const mStyle = MISSION_STYLE[mission];
  const activeAnalysis: SalesWorkAnalysisSnapshot | null = aiState?.result ?? customer.latestAnalysis ?? null;
  const websiteHref = safeExternalUrl(customer.website);
  const linkedinHref = safeExternalUrl(customer.linkedin);
  const localClock = buyerLocalClock(customer.timezone, customer.country);
  const countryEntry = countryInfo(customer.country);
  const isCompleted = info.task.status === 'completed';
  const scripts = React.useMemo(
    () =>
      buildRescueScripts({
        contactName: customer.name,
        companyName: customer.company || customer.name,
        products: customer.interestedProducts,
        projectName: projectName || '',
      }),
    [customer.name, customer.company, customer.interestedProducts, projectName],
  );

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
    const noteText = draft.note.trim() || `已延后至 ${targetDay}（${label}）继续跟进。`;
    void onSave('defer', { nextDay: targetDay, note: noteText, advanceNext: true });
  };

  async function handleSaveDecisionMaker(event: React.FormEvent) {
    event.preventDefault();
    const payload: Record<string, string> = {};
    if (enrichName.trim()) payload.name = enrichName.trim();
    if (enrichTitle.trim()) payload.title = enrichTitle.trim();
    if (enrichEmail.trim()) payload.email = enrichEmail.trim();
    if (enrichSocial.trim()) {
      if (/linkedin\.com/i.test(enrichSocial.trim())) payload.linkedin = enrichSocial.trim();
      else payload.whatsapp = enrichSocial.trim();
    }
    if (!Object.keys(payload).length) {
      toast.info(t('coop.gateNeedField'));
      return;
    }
    setSavingContact(true);
    try {
      await apiPut('/customers/' + customer.id, payload, {
        headers: projectId ? { 'x-project-id': projectId } : undefined,
      });
      toast.success(t('coop.gateSaved'));
      if (!draft.checks.includes('profile')) {
        onEdit({ checks: [...draft.checks, 'profile'] });
      }
      setEnrichName('');
      setEnrichTitle('');
      setEnrichEmail('');
      setEnrichSocial('');
      await onCustomerUpdated();
    } catch (error) {
      toast.error(toErrorMessage(error, t('daily.error')));
    } finally {
      setSavingContact(false);
    }
  }

  async function handleAutoLookupContacts() {
    setLookingUpContact(true);
    try {
      await apiPost(
        `/customers/${customer.id}/enrich-contact`,
        { promoteIfGeneric: true },
        { headers: projectId ? { 'x-project-id': projectId } : undefined, timeout: 90000 },
      );
      toast.success('已完成官网联系人补查并刷新档案');
      await onCustomerUpdated();
    } catch (error) {
      toast.error(toErrorMessage(error, '未能从官网提取到新的联系人，可在下方手动补录'));
    } finally {
      setLookingUpContact(false);
    }
  }

  const quotationsCount = customer.quotations?.length ?? 0;
  const lettersCount = customer.recentLetters?.length ?? 0;
  const backdropTheme = customer.visualBackdrop?.theme ?? 'general';
  const customImageUrl = customer.visualBackdrop?.imageUrl;
  const isCustomPhoto = Boolean(customImageUrl) && !backdropFailed;
  const backdropSrc = backdropFailed ? '' : customImageUrl || `/assets/deck/${backdropTheme}.jpg`;

  const dealStageIdx = resolveDealStageIndex(customer.status || 'pending', quotationsCount, lettersCount);
  const stageLabel = CUSTOMER_STAGE_LABEL[customer.status || 'pending'] ?? '待开发';
  const plannedLabel = formatPlannedDayLabel(info.task.plannedDay, today, localClock?.time);
  const potentialLabel = customer.grade
    ? `${customer.grade} · 重点客户`
    : mission === 'closing'
      ? '高意向商机'
      : mission === 'bespoke'
        ? '重点潜力'
        : '常规跟进';

  const heroTags = React.useMemo(() => {
    const tags: string[] = [];
    if (customer.industry?.trim()) tags.push(customer.industry.trim());
    if (customer.interestedProducts?.trim()) {
      const firstProd = customer.interestedProducts.split(/[，,;；/]/)[0]?.trim();
      if (firstProd && firstProd !== customer.industry?.trim()) tags.push(firstProd);
    }
    if (customer.grade?.trim()) tags.push(`${customer.grade.trim()} 级`);
    return tags.slice(0, 3);
  }, [customer.industry, customer.interestedProducts, customer.grade]);

  return (
    <div className="daily-luxury-shell min-w-0" data-testid="daily-battle-card-body">
      {/* Warm Champagne Editorial Stage + Espresso Hero Card + 5-Stage Golden Stepper */}
      <div className="deck-stage px-3.5 pb-4 pt-5 sm:px-6 sm:pb-5 sm:pt-6" data-testid="daily-3d-deck-stage">
        {/* Subtle Champagne Silk Wave Flourish along Stage Floor */}
        <svg
          className="pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full opacity-55 dark:opacity-15"
          viewBox="0 0 1200 120"
          preserveAspectRatio="none"
          aria-hidden
        >
          <path
            d="M0,78 C240,122 440,26 700,72 C930,112 1080,44 1200,66"
            fill="none"
            stroke="#d8b992"
            strokeWidth="1.5"
          />
          <path
            d="M0,96 C290,46 530,118 820,76 C1000,50 1120,92 1200,82"
            fill="none"
            stroke="#e4ccb0"
            strokeWidth="1"
          />
        </svg>

        <div className="relative z-10 mx-auto grid max-w-[980px] grid-cols-[minmax(0,1fr)] items-center gap-3 sm:grid-cols-[36px_minmax(0,1fr)_36px] sm:gap-3.5">
          {/* Left Floating Arrow (Desktop) */}
          <button
            type="button"
            disabled={!canStep}
            onClick={onPrevCard}
            aria-label={t('battleCard.prevCard')}
            className="hidden h-9 w-9 items-center justify-center rounded-full border border-[#dfd2c2] bg-white/85 text-[#4a3a2f] shadow-sm backdrop-blur-md transition-all hover:scale-105 hover:border-[#2a1f1a] hover:bg-[#2a1f1a] hover:text-white disabled:opacity-35 dark:border-border dark:bg-card/85 dark:text-foreground sm:inline-flex"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </button>

          {/* 3D Perspective Espresso Card Stack */}
          <div className="deck-3d-stack min-w-0 sm:pb-2.5 sm:pr-3.5">
            {upcomingCount >= 2 ? <div className="deck-3d-layer-2" aria-hidden /> : null}
            {upcomingCount >= 1 ? (
              <button
                type="button"
                onClick={onNextCard}
                title={nextCompanyName ? `${t('battleCard.nextCard')}：${nextCompanyName}` : t('battleCard.nextCard')}
                aria-label={nextCompanyName ? `${t('battleCard.nextCard')}：${nextCompanyName}` : t('battleCard.nextCard')}
                className="deck-3d-layer-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            ) : null}

            {/* Active Front Editorial Espresso Card */}
            <div key={info.task.id} className="deck-3d-hero">
              {/* 4-Tier Dynamic Backdrop Photo Layer */}
              {backdropSrc ? (
                <img
                  src={backdropSrc}
                  alt=""
                  aria-hidden
                  onError={() => setBackdropFailed(true)}
                  className={cn(
                    'pointer-events-none absolute inset-y-0 right-0 h-full select-none object-cover',
                    isCustomPhoto ? 'w-full sm:w-[60%]' : 'w-full object-right',
                  )}
                />
              ) : null}
              <div className="deck-hero-photo-scrim pointer-events-none absolute inset-0" aria-hidden />
              <div className="deck-hero-bottom-scrim pointer-events-none absolute inset-0" aria-hidden />

              {/* Top + Main Identity Area */}
              <div className="relative z-10 px-5 pb-4 pt-5 sm:px-6 sm:pb-5 sm:pt-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 max-w-xl flex-1 space-y-2.5">
                    {/* Eyebrow Pills */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded-full border border-white/15 bg-black/35 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#f6ece0] backdrop-blur-sm">
                        {t('battleCard.cardIndex', { index: String(cardNumber).padStart(2, '0'), total: totalCards })}
                      </span>
                      <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur-sm', mStyle.glassPill)}>
                        <span className={cn('h-1.5 w-1.5 rounded-full', mStyle.dot)} aria-hidden />
                        {t(`coop.mission.${mission}`)}
                      </span>
                      {isCompleted ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/45 bg-emerald-500/25 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-100">
                          <CheckCircle2 className="h-3 w-3" aria-hidden />
                          {t('daily.completed')}
                        </span>
                      ) : (
                        <WorkStatusBadge status={info.task.status} surface="dark" />
                      )}
                    </div>

                    {/* Company Name & Buyer Subtitle */}
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="break-words text-xl font-bold tracking-tight text-white sm:text-[1.5rem] sm:leading-8">
                          {customer.company || customer.name}
                        </h2>
                        <Link
                          to={customerDetailPath(info.task.customerId)}
                          aria-label={t('daily.customer')}
                          className="text-stone-300/80 transition-colors hover:text-amber-200"
                        >
                          <ExternalLink className="h-4 w-4" aria-hidden />
                        </Link>
                      </div>
                      <p className="mt-0.5 text-xs text-stone-200/85">
                        <strong className="font-medium text-white">{customer.name}</strong>
                        {customer.title ? ` · ${customer.title}` : ''}
                        {customer.industry ? ` · ${customer.industry}` : ''}
                      </p>
                    </div>

                    {/* Warm Frosted Attribute Tags */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {countryEntry || customer.country || localClock ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/30 px-2.5 py-0.5 text-[11px] font-medium text-stone-100 backdrop-blur-sm">
                          <CountryFlag value={customer.country} />
                          <span>{countryEntry?.name || customer.country || ''}</span>
                          {localClock ? (
                            <>
                              <span className="opacity-55">·</span>
                              <span className="tabular-nums">{localClock.time}</span>
                              {localClock.working ? (
                                <span
                                  className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]"
                                  aria-label={t('battleCard.workingHours')}
                                />
                              ) : null}
                            </>
                          ) : null}
                        </span>
                      ) : null}
                      {heroTags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex max-w-[180px] truncate rounded-full border border-white/12 bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-stone-100/95 backdrop-blur-sm"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Top-Right Frosted View Customer Button */}
                  <Link
                    to={customerDetailPath(info.task.customerId)}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/22 bg-black/30 px-3.5 text-xs font-medium text-[#fdf7ef] backdrop-blur-md transition-colors hover:border-amber-200/50 hover:bg-black/50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    <span>{t('daily.customer')}</span>
                    <ChevronRight className="h-3.5 w-3.5 opacity-80" aria-hidden />
                  </Link>
                </div>
              </div>

              {/* Bottom Glass Telemetry + Illuminated 5-Stage Golden Progression Ribbon */}
              <div className="relative z-10 grid gap-3 border-t border-white/12 bg-black/30 px-5 py-3 backdrop-blur-md lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-center sm:px-6">
                {/* Left 3 Commercial Metrics */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-amber-200/20 bg-white/8 text-amber-200">
                      <Target className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] text-stone-300/80">当前阶段</p>
                      <p className="truncate text-xs font-semibold text-white">{stageLabel}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-amber-200/20 bg-white/8 text-amber-200">
                      <Calendar className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] text-stone-300/80">计划跟进</p>
                      <p className="truncate text-xs font-semibold tabular-nums text-white">{plannedLabel}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-amber-200/20 bg-white/8 text-amber-200">
                      <BarChart3 className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] text-stone-300/80">客户潜力</p>
                      <p className="truncate text-xs font-semibold text-white">{potentialLabel}</p>
                    </div>
                  </div>
                </div>

                {/* Right 5-Stage Champagne-Gold Stepper */}
                <div className="relative flex items-center justify-between pt-1 lg:pl-4 lg:pt-0" aria-label="商机推进阶段">
                  <div
                    className="pointer-events-none absolute left-4 right-4 top-[11px] h-px bg-gradient-to-r from-amber-300/45 via-amber-200/40 to-white/20 lg:left-8"
                    aria-hidden
                  />
                  {DEAL_STAGES.map((label, idx) => {
                    const reached = idx < dealStageIdx;
                    const current = idx === dealStageIdx;
                    return (
                      <div key={label} className="relative z-10 flex flex-col items-center gap-1">
                        <span
                          className={cn(
                            'flex h-3.5 w-3.5 items-center justify-center rounded-full border transition-all',
                            current
                              ? 'deck-stage-orb-active border-amber-200 bg-amber-400'
                              : reached
                                ? 'border-amber-300/80 bg-amber-400/75'
                                : 'border-white/35 bg-[#2a201b]',
                          )}
                        >
                          {current ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
                        </span>
                        <span
                          className={cn(
                            'whitespace-nowrap text-[10px] leading-none',
                            current ? 'font-semibold text-amber-100' : reached ? 'text-stone-200/85' : 'text-stone-400/85',
                          )}
                        >
                          {label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Right Floating Arrow (Desktop) */}
          <button
            type="button"
            disabled={!canStep}
            onClick={onNextCard}
            aria-label={t('battleCard.nextCard')}
            className="hidden h-9 w-9 items-center justify-center rounded-full border border-[#dfd2c2] bg-white/85 text-[#4a3a2f] shadow-sm backdrop-blur-md transition-all hover:scale-105 hover:border-[#2a1f1a] hover:bg-[#2a1f1a] hover:text-white disabled:opacity-35 dark:border-border dark:bg-card/85 dark:text-foreground sm:inline-flex"
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </div>

        {/* Slim Warm-Gold Magnetic Hover Dock */}
        {dock ? <div className="relative z-10 mt-3.5">{dock}</div> : null}
      </div>

      {/* Main 2-Card Floating Action Workbench */}
      <div className="grid min-w-0 gap-4 p-3.5 sm:p-5 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        {/* LEFT LUXURY WHITE CARD: Contact Channels, Commercial Specs & Dual Timeline */}
        <div className="daily-luxury-card flex min-w-0 flex-col gap-4 p-4 sm:p-5">
          {info.task.reviewRequired ? (
            <p role="status" className="rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-xs leading-5 text-rose-800 dark:text-rose-200">
              <strong>{t('daily.review')}</strong> · {t('daily.reviewHint')}
            </p>
          ) : null}

          {/* Multi-Channel Reachability Chips */}
          <div>
            <p className="mb-2 text-xs font-semibold text-foreground">{t('battleCard.reachTitle')}</p>
            <div className="flex flex-wrap gap-1.5">
              {customer.email ? (
                <button
                  type="button"
                  onClick={() => copyText(customer.email!, customer.email)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors',
                    customer.isGenericEmail
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-300'
                      : 'border-border bg-surface/60 text-foreground hover:border-foreground/40 hover:bg-card',
                  )}
                >
                  <Mail className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden />
                  <span className="max-w-52 truncate">{customer.email}</span>
                  {customer.isGenericEmail ? <span className="text-[10px] font-semibold">(泛邮箱)</span> : null}
                  <Copy className="h-3 w-3 text-muted-foreground" aria-hidden />
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                  <span>{t('battleCard.missingEmail')}</span>
                </span>
              )}

              {websiteHref ? (
                <a
                  href={websiteHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface/60 px-2.5 py-1.5 text-xs text-foreground transition-colors hover:border-foreground/40 hover:bg-card"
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
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface/60 px-2.5 py-1.5 text-xs text-foreground hover:border-foreground/40 hover:bg-card"
                >
                  <Phone className="h-3 w-3 text-muted-foreground" aria-hidden />
                  <span>{customer.phone}</span>
                </button>
              ) : null}

              {customer.whatsapp ? (
                <button
                  type="button"
                  onClick={() => copyText(customer.whatsapp!, 'WhatsApp')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface/60 px-2.5 py-1.5 text-xs text-foreground hover:border-foreground/40 hover:bg-card"
                >
                  <WhatsAppIcon />
                  <span>WhatsApp</span>
                </button>
              ) : null}

              {linkedinHref ? (
                <a
                  href={linkedinHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface/60 px-2.5 py-1.5 text-xs text-foreground hover:border-foreground/40 hover:bg-card"
                >
                  <LinkedInIcon />
                  <span>LinkedIn</span>
                  <ExternalLink className="h-3 w-3 text-muted-foreground" aria-hidden />
                </a>
              ) : null}

              {customer.alternateContacts && customer.alternateContacts.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowAltContacts((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface/60 px-2.5 py-1.5 text-xs text-muted-foreground hover:border-foreground/40 hover:text-foreground"
                >
                  <Users className="h-3 w-3" aria-hidden />
                  <span>{t('battleCard.altContacts', { count: customer.alternateContacts.length })}</span>
                </button>
              ) : null}
            </div>

            {showAltContacts && customer.alternateContacts?.length ? (
              <ul className="mt-2 space-y-1 rounded-lg border border-border/80 bg-surface/50 p-2 text-xs">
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

          {/* Procurement & Commercial Specs 2x2 Box with Delicate Line Icons */}
          <div className="border-t border-border/70 pt-3.5">
            <div className="mb-2 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-foreground">{t('battleCard.specsTitle')}</span>
              {quotationsCount > 0 ? (
                <Link
                  to={`${ROUTES.quotations}?customerId=${customer.id}`}
                  className="text-[11px] font-semibold text-amber-800 hover:underline dark:text-amber-300"
                >
                  {t('battleCard.quotesCount', { count: quotationsCount })} ›
                </Link>
              ) : (
                <span className="text-[11px] text-muted-foreground">{t('battleCard.noQuotes')}</span>
              )}
            </div>
            <div className="grid grid-cols-2 divide-x divide-y divide-border/60 overflow-hidden rounded-xl border border-border/75 bg-surface/35 text-xs">
              <div className="flex items-start gap-2 p-2.5">
                <Package className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[10.5px] text-muted-foreground">{t('battleCard.specProducts')}</p>
                  <p className="mt-0.5 break-words font-medium text-foreground">
                    {customer.interestedProducts || t('battleCard.unfilled')}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2 p-2.5">
                <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[10.5px] text-muted-foreground">{t('battleCard.specQty')}</p>
                  <p className="mt-0.5 break-words font-medium text-foreground">
                    {customer.expectedQuantity || t('battleCard.unfilled')}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2 p-2.5">
                <Box className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[10.5px] text-muted-foreground">{t('battleCard.specMoq')}</p>
                  <p className="mt-0.5 break-words font-medium text-foreground">
                    {customer.moq || t('battleCard.unfilled')}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2 p-2.5">
                <Tag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[10.5px] text-muted-foreground">{t('battleCard.specTargetPrice')}</p>
                  <p className="mt-0.5 break-words font-medium text-foreground">
                    {[customer.targetPrice, customer.requirementNotes].filter(Boolean).join(' · ') || t('battleCard.unfilled')}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Dual Activity Timeline */}
          <div className="border-t border-border/70 pt-3.5">
            <div className="mb-2 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-foreground">{t('battleCard.timelineTitle')}</span>
              <Link
                to={customerDetailPath(info.task.customerId)}
                className="text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                全部记录 ({timelineItems.length}) ›
              </Link>
            </div>
            {timelineItems.length ? (
              <ul className="space-y-2.5 text-xs">
                {timelineItems.map((item) => (
                  <li key={item.id} className="flex items-start gap-2.5 border-b border-dashed border-border/60 pb-2.5 last:border-b-0 last:pb-0">
                    <span
                      className={cn(
                        'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                        item.kind === 'auto'
                          ? 'bg-amber-500'
                          : item.kind === 'manual'
                            ? 'bg-stone-500'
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

        {/* RIGHT LUXURY WHITE CARD: Synergy Strip -> Tailored Mission Toolkit -> Milestones -> Closeout */}
        <div className="daily-luxury-card flex min-w-0 flex-col gap-3.5 p-4 sm:p-5" data-testid="daily-detail-body">
          {/* Compact Warm Auto x Human Synergy Strip */}
          <div
            className="grid gap-2.5 rounded-xl border border-[#e9dfd2] bg-[#faf6f0] px-3 py-2.5 text-xs dark:border-border dark:bg-surface/60 sm:grid-cols-2"
            data-testid="battle-card-coop-banner"
          >
            <div className="flex items-start gap-2 min-w-0">
              <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8b6d4b] dark:text-muted-foreground" aria-hidden />
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold text-[#7c6348] dark:text-muted-foreground">{t('coop.autoLabel')}</p>
                <p className="mt-0.5 leading-5 text-foreground/90">{customer.coop?.autoSummary || t('daily.autoWaiting')}</p>
              </div>
            </div>
            <div className="flex items-start gap-2 min-w-0 border-t border-[#e9dfd2] pt-2 dark:border-border sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
              <UserCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8b5e34] dark:text-amber-300" aria-hidden />
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold text-[#7a4f28] dark:text-amber-300">{t('coop.humanLabel')}</p>
                <p className="mt-0.5 font-medium leading-5 text-foreground">{customer.coop?.humanGuidance || info.task.reason}</p>
              </div>
            </div>
          </div>

          {actionError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{actionError}</p> : null}
          {notice ? (
            <p role="status" className="flex items-center gap-1.5 rounded-lg border border-status-developed/25 bg-status-developed/10 px-3 py-2 text-xs text-status-developed">
              <Check className="h-3.5 w-3.5" aria-hidden />
              {notice}
            </p>
          ) : null}

          {/* 3-Tab Right Workspace: Mission Toolkit (default) | AI Intel | AI Pre-Draft */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setRightTab('toolkit')}
                  className={cn(
                    '-mb-px border-b-2 pb-2 text-xs font-semibold transition-colors',
                    rightTab === 'toolkit'
                      ? 'border-[#2a1f1a] text-foreground dark:border-amber-300'
                      : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Target className="mr-1 inline h-3.5 w-3.5 text-purple-600 dark:text-purple-400" aria-hidden />
                  {t('coop.tabToolkit')}
                </button>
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
                  <Sparkles className="mr-1 inline h-3.5 w-3.5 text-muted-foreground" aria-hidden />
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
                className="mb-1.5 h-7 border-[#e2d2be] bg-[#faf5ee] px-2.5 text-xs text-[#6f4e2b] hover:border-[#cfa97c] hover:bg-[#f5ebd9] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                loading={aiState?.loading}
                disabled={isCompleted}
                onClick={() => {
                  setRightTab('intel');
                  void onRunAi();
                }}
              >
                {!aiState?.loading ? <Sparkles className="h-3 w-3 text-amber-600 dark:text-amber-300" aria-hidden /> : null}
                {t('daily.ai')}
              </Button>
            </div>

            <div className="pt-3" data-testid="battle-card-mission-toolkit">
              {rightTab === 'toolkit' ? (
                mission === 'cross_channel' ? (
                  <div className={cn('rounded-lg border p-3', mStyle.box)}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className={cn('text-xs font-semibold', mStyle.accent)}>{t('coop.crossTitle')}</p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={() => {
                          copyText(scripts[scriptCh], t(scriptCh === 'wa' ? 'coop.chWa' : scriptCh === 'li' ? 'coop.chLi' : 'coop.chPhone'));
                          if (!draft.checks.includes('signals')) onEdit({ checks: [...draft.checks, 'signals'] });
                        }}
                      >
                        <Copy className="h-3 w-3" aria-hidden />
                        {t('coop.copyScript')}
                      </Button>
                    </div>
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {(
                        [
                          ['wa', 'coop.chWa'],
                          ['li', 'coop.chLi'],
                          ['phone', 'coop.chPhone'],
                        ] as const
                      ).map(([ch, labelKey]) => {
                        const active = scriptCh === ch;
                        const activeCls =
                          ch === 'wa'
                            ? 'border-[#16a34a] bg-[#16a34a] text-white'
                            : ch === 'li'
                              ? 'border-[#0A66C2] bg-[#0A66C2] text-white'
                              : 'border-foreground bg-foreground text-background';
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => setScriptCh(ch)}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                              active
                                ? activeCls
                                : 'border-border bg-card text-foreground/85 hover:border-foreground/40 hover:text-foreground',
                            )}
                          >
                            {ch === 'wa' ? (
                              <WhatsAppIcon monochrome={active} className="h-3.5 w-3.5" />
                            ) : ch === 'li' ? (
                              <LinkedInIcon monochrome={active} className="h-3.5 w-3.5" />
                            ) : (
                              <Phone className="h-3 w-3 shrink-0" aria-hidden />
                            )}
                            <span>{t(labelKey)}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="rounded-md border border-border/80 bg-card px-3 py-2 text-xs leading-6 text-foreground">
                      {scripts[scriptCh]}
                    </div>
                  </div>
                ) : mission === 'gatekeeper' ? (
                  <form onSubmit={(e) => void handleSaveDecisionMaker(e)} className={cn('rounded-lg border p-3', mStyle.box)}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className={cn('text-xs font-semibold', mStyle.accent)}>{t('coop.gateTitle')}</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        loading={lookingUpContact}
                        onClick={() => void handleAutoLookupContacts()}
                      >
                        {!lookingUpContact ? <Search className="h-3 w-3" aria-hidden /> : null}
                        {t('coop.gateAutoLookup')}
                      </Button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        className="h-8 bg-card text-xs"
                        placeholder={t('coop.gateNamePh')}
                        value={enrichName}
                        onChange={(e) => setEnrichName(e.target.value)}
                      />
                      <Input
                        className="h-8 bg-card text-xs"
                        placeholder={t('coop.gateTitlePh')}
                        value={enrichTitle}
                        onChange={(e) => setEnrichTitle(e.target.value)}
                      />
                      <Input
                        type="email"
                        className="h-8 bg-card text-xs"
                        placeholder={t('coop.gateEmailPh')}
                        value={enrichEmail}
                        onChange={(e) => setEnrichEmail(e.target.value)}
                      />
                      <Input
                        className="h-8 bg-card text-xs"
                        placeholder={t('coop.gateSocialPh')}
                        value={enrichSocial}
                        onChange={(e) => setEnrichSocial(e.target.value)}
                      />
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">保存后将同步更新客户档案</span>
                      <Button type="submit" size="sm" className="h-7 text-xs" loading={savingContact} data-testid="coop-gate-save">
                        {t('coop.gateSave')}
                      </Button>
                    </div>
                  </form>
                ) : mission === 'closing' ? (
                  <div className={cn('rounded-lg border p-3', mStyle.box)}>
                    <p className={cn('mb-1 text-xs font-semibold', mStyle.accent)}>{t('coop.closeTitle')}</p>
                    <p className="mb-2.5 text-xs leading-5 text-muted-foreground">
                      {customer.coop?.humanGuidance}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm" className="h-8 text-xs">
                        <Link to={`${ROUTES.quotations}?customerId=${customer.id}`}>
                          <ReceiptText className="h-3.5 w-3.5" aria-hidden />
                          {t('coop.closeOpenQuotes')}
                        </Link>
                      </Button>
                      <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onOpenFollowUpDialog}>
                        <NotebookPen className="h-3.5 w-3.5" aria-hidden />
                        {t('coop.closeLogAction')}
                      </Button>
                      <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onOpenLetterDialog(Boolean(activeAnalysis?.emailDraft))}>
                        <Mail className="h-3.5 w-3.5" aria-hidden />
                        {t('coop.closeBespokeMail')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className={cn('rounded-lg border p-3', mStyle.box)}>
                    <p className={cn('mb-1 text-xs font-semibold', mStyle.accent)}>{t('coop.bespokeTitle')}</p>
                    <p className="mb-2.5 text-xs leading-5 text-muted-foreground">
                      {customer.coop?.humanGuidance}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 bg-card text-xs"
                        onClick={() => {
                          onEdit({
                            note: (draft.note ? `${draft.note}\n` : '') + '跟进策略：保持自动邮件跟进，并配合社媒与实拍资料触达。',
                          });
                          toast.success(t('coop.bespokeCombo'));
                        }}
                      >
                        {t('coop.bespokeCombo')}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 bg-card text-xs"
                        onClick={() => {
                          onEdit({
                            note: (draft.note ? `${draft.note}\n` : '') + '跟进策略：重点客户转为人工专攻，准备定制资料与试单方案。',
                          });
                          toast.success(t('coop.bespokeSolo'));
                        }}
                      >
                        {t('coop.bespokeSolo')}
                      </Button>
                      <Button
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => onOpenLetterDialog(Boolean(activeAnalysis?.emailDraft))}
                      >
                        <Mail className="h-3.5 w-3.5" aria-hidden />
                        {t('coop.bespokeMail')}
                      </Button>
                    </div>
                  </div>
                )
              ) : aiState?.loading ? (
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
                    {t('coop.manualMail')}
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* Human Action Bar (Primary = Log Human Touchpoint) + 4 Real Conversion Milestone Chips */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border/80 bg-surface/45 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                className="h-8 bg-[#261c17] text-xs text-white hover:bg-[#3a2b23] dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400"
                onClick={onOpenFollowUpDialog}
                data-testid="battle-card-log-touch"
              >
                <NotebookPen className="h-3.5 w-3.5" aria-hidden />
                {t('coop.logTouch')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => onOpenLetterDialog(Boolean(activeAnalysis?.emailDraft))}
                data-testid="battle-card-draft-email"
              >
                <Mail className="h-3.5 w-3.5" aria-hidden />
                {t('coop.manualMail')}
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
                    <span>{t(`coop.ms.${check}`)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fast Closeout: Collaborative Outcome Presets + Notes + Next Action + Quick Defer */}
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
                    ['coop.preSocialLabel', 'coop.preSocial'],
                    ['coop.preGateLabel', 'coop.preGate'],
                    ['coop.preCloseLabel', 'coop.preClose'],
                    ['coop.preSkipLabel', 'coop.preSkip'],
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
    </div>
  );
}
