import * as React from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Ban,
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
  Pencil,
  Phone,
  PlayCircle,
  ReceiptText,
  Save,
  Search,
  Sparkles,
  Tag,
  Target,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FacebookIcon, InstagramIcon, LinkedInIcon, WhatsAppIcon } from '@/components/common/brand-icons';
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
  if (!plannedDay) return localTime ? localTime : '待安排';
  if (plannedDay === today) return localTime ? `今日 ${localTime}` : '今日';
  return plannedDay.slice(5);
}

function getCustomerInitials(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean) return 'KH';
  if (/[\u4e00-\u9fff]/.test(clean)) {
    return clean.replace(/\s+/g, '').slice(0, 2);
  }
  const words = clean.split(/[\s&/.-]+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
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

type HumanToolKey = 'closing' | 'cross_channel' | 'gatekeeper';

function resolveDefaultTool(mission?: SalesWorkCoopMission): HumanToolKey {
  if (mission === 'closing' || mission === 'gatekeeper' || mission === 'cross_channel') {
    return mission;
  }
  return 'cross_channel';
}

type ScriptRole = 'buyer' | 'boss';
type ScriptLang = 'en' | 'local';

interface LocalLangInfo {
  code: 'de' | 'fr' | 'es' | 'jp' | 'it' | 'pt' | 'nl' | 'sv' | 'ar';
  label: string;
}

function detectLocalLanguage(country?: string): LocalLangInfo | null {
  const code = countryInfo(country)?.code?.toUpperCase();
  if (!code) return null;
  if (['DE', 'AT', 'CH'].includes(code)) return { code: 'de', label: '德语' };
  if (['FR', 'BE'].includes(code)) return { code: 'fr', label: '法语' };
  if (['ES', 'MX', 'CL', 'CO', 'AR', 'PE'].includes(code)) return { code: 'es', label: '西语' };
  if (code === 'JP') return { code: 'jp', label: '日语' };
  if (code === 'IT') return { code: 'it', label: '意语' };
  if (['BR', 'PT'].includes(code)) return { code: 'pt', label: '葡语' };
  if (code === 'NL') return { code: 'nl', label: '荷语' };
  if (code === 'SE') return { code: 'sv', label: '瑞语' };
  if (['AE', 'SA', 'QA', 'KW'].includes(code)) return { code: 'ar', label: '阿语问候' };
  return null;
}

function buildLinkedInSearchUrl(company: string): string {
  const cleanCompany = company.replace(/"/g, '').trim();
  const q = cleanCompany
    ? `site:linkedin.com/in "${cleanCompany}" (buyer OR purchasing OR sourcing OR procurement OR founder)`
    : 'site:linkedin.com/in (buyer OR purchasing OR sourcing)';
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

function extractPhoneDigits(raw?: string): string {
  if (!raw) return '';
  if (/wa\.me\/(\d{7,15})/i.test(raw)) {
    return raw.match(/wa\.me\/(\d{7,15})/i)?.[1] ?? '';
  }
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? digits : '';
}

function buildRescueScripts(params: {
  contactName: string;
  companyName: string;
  products: string;
  projectName: string;
  role: ScriptRole;
  lang: ScriptLang;
  localLang: LocalLangInfo | null;
  hasSentEmail: boolean;
}): { wa: string; li: string; ig: string; fb: string; phone: string } {
  const firstName = params.contactName.split(/\s+/)[0] || 'there';
  const company = params.companyName || 'your team';
  const prod = params.products || 'custom product options';
  const brand = params.projectName || 'our factory';
  const isBoss = params.role === 'boss';
  const sent = params.hasSentEmail;

  const ig = sent
    ? `Hi ${company} team! Love your recent posts — we just sent a brief email with custom ${prod} ideas & sample options from ${brand}. Would love to hear your thoughts!`
    : `Hi ${company} team! Love your brand aesthetic & recent collection. We are a direct manufacturer (${brand}) specializing in ${prod} with flexible trial MOQs — happy to share a few custom sample ideas anytime!`;
  const fb = sent
    ? `Hi ${firstName} / ${company} team, we sent a brief email regarding custom ${prod} from ${brand}. Reaching out here as well in case Messenger is easier for your sourcing team!`
    : `Hi ${company} team, saw your page and loved your product line! We manufacture custom ${prod} at ${brand} with fast sampling and flexible MOQs — could you point me to the best contact for sourcing?`;

  if (!sent) {
    if (isBoss) {
      return {
        wa: `Hi ${firstName}, quick note from ${brand} — we help brands like ${company} upgrade ${prod} with flexible trial MOQs and fast custom samples. Would it make sense to share 2–3 sample photos for reference?`,
        li: `Hi ${firstName} — really like ${company}'s brand positioning around ${prod}. We work directly with founders/brand teams on custom runs and fast sampling. Happy to connect here!`,
        ig,
        fb,
        phone: `Hi ${firstName}, this is [Your Name] from ${brand}. We manufacture custom ${prod} for brands like ${company} — just checking if you review new supplier options directly or prefer I coordinate with your buyer?`,
      };
    }
    return {
      wa: `Hi ${firstName}, quick note from ${brand} — we supply custom ${prod} with flexible MOQs and fast sampling. Just wanted to check if you are the right person for sourcing at ${company} or if I should reach a colleague on your team?`,
      li: `Hi ${firstName} — noticed ${company}'s focus on ${prod}. We support brands directly from our factory (${brand}) with custom samples & tiered pricing — happy to connect here!`,
      ig,
      fb,
      phone: `Hi ${firstName}, this is [Your Name] from ${brand}. We specialize in custom ${prod} for companies like ${company} — just checking whether sourcing goes through you or your purchasing colleague?`,
    };
  }

  if (params.lang === 'local' && params.localLang) {
    switch (params.localLang.code) {
      case 'de':
        return {
          wa: isBoss
            ? `Guten Tag ${firstName}, kurze Nachricht von ${brand}: Wir fertigen maßgeschneiderte Lösungen für ${prod} mit flexibler Mindestbestellmenge. Ich habe Ihnen kurz per E-Mail geschrieben — darf ich Ihnen ein Muster zusenden?`
            : `Guten Tag ${firstName}, ich habe Ihnen eine kurze E-Mail mit Spezifikationen und Preisen zu ${prod} für ${company} gesendet. Sind Sie die richtige Ansprechperson für den Einkauf?`,
          li: isBoss
            ? `Guten Tag ${firstName}, ich verfolge ${company} sehr interessiert. Wir unterstützen Marken bei ${prod} mit kurzen Musterlaufzeiten — freue mich auf eine Vernetzung!`
            : `Guten Tag ${firstName}, ich habe Ihnen kurz zu ${prod} für ${company} geschrieben. Falls LinkedIn bequemer ist, tausche ich mich gern hier mit Ihnen aus.`,
          ig,
          fb,
          phone: `Guten Tag ${firstName}, hier spricht [Ihr Name] von ${brand}. Ich habe Ihnen kurz zu ${prod} für ${company} geschrieben — ich wollte nur kurz prüfen, ob der Einkauf über Sie läuft?`,
        };
      case 'fr':
        return {
          wa: isBoss
            ? `Bonjour ${firstName}, petit message de ${brand} : nous accompagnons les marques sur ${prod} avec de petites séries test et des échantillons rapides. Je viens de vous envoyer un e-mail rapide.`
            : `Bonjour ${firstName}, je viens de vous envoyer un court e-mail concernant ${prod} pour ${company}. Êtes-vous bien la bonne personne pour les achats ?`,
          li: `Bonjour ${firstName}, j'ai remarqué l'approche de ${company} sur ${prod}. Je vous ai envoyé une courte note par e-mail — ravi d'échanger ici si c'est plus simple.`,
          ig,
          fb,
          phone: `Bonjour ${firstName}, ici [Votre Nom] de ${brand}. Je vous ai envoyé un e-mail rapide au sujet de ${prod} pour ${company} — je voulais simplement confirmer si vous gérez ce sourcing ?`,
        };
      case 'es':
        return {
          wa: isBoss
            ? `Hola ${firstName}, te escribo brevemente desde ${brand}. Fabricamos ${prod} con pedidos iniciales flexibles y muestras rápidas para marcas como ${company}. Te envié un correo con ideas.`
            : `Hola ${firstName}, te envié un correo breve con opciones y precios de ${prod} para ${company}. ¿Eres la persona encargada de compras o debería contactar a alguien más en tu equipo?`,
          li: `Hola ${firstName}, vi el trabajo de ${company} en ${prod}. Te dejé un correo breve; encantado de conectar por aquí si te resulta más práctico.`,
          ig,
          fb,
          phone: `Hola ${firstName}, te saluda [Tu Nombre] de ${brand}. Te envié un breve correo sobre ${prod} para ${company}; llamaba solo para confirmar si llevas tú este tema de compras.`,
        };
      case 'jp':
        return {
          wa: isBoss
            ? `${firstName}様、突然のご連絡失礼いたします。${brand}の担当です。${company}様向けに${prod}の小ロット試作・サンプル対応のご案内をメールいたしました。ご確認いただけますと幸いです。`
            : `${firstName}様、お世話になっております。${brand}です。${company}様向けに${prod}の仕様・お見積り案内をメールでお送りいたしました。ご担当窓口でお間違いないでしょうか。`,
          li: `${firstName}様、${company}様の${prod}の展開を拝見いたしました。メールでも簡単にご案内をお送りしております。よろしければこちらでも繋がらせていただけますでしょうか。`,
          ig,
          fb,
          phone: `お忙しいところ恐れ入ります。${brand}の[お名前]と申します。先ほど${prod}の件でメールをお送りしたのですが、仕入れご担当者様はお手すきの際にご確認いただけますでしょうか。`,
        };
      case 'it':
        return {
          wa: `Buongiorno ${firstName}, breve messaggio da ${brand}: le ho inviato una mail su ${prod} per ${company}. Posso confermare se è lei il referente acquisti?`,
          li: `Buongiorno ${firstName}, apprezzo molto il lavoro di ${company} su ${prod}. Le ho scritto via mail, felice di restare in contatto anche qui su LinkedIn.`,
          ig,
          fb,
          phone: `Buongiorno ${firstName}, sono [Il Suo Nome] di ${brand}. Le ho inviato una breve email riguardo ${prod} per ${company} — chiamavo solo per sapere se se ne occupa lei.`,
        };
      case 'pt':
        return {
          wa: `Olá ${firstName}, mensagem rápida da ${brand}: enviei um e-mail com opções de ${prod} para a ${company}. Você é a pessoa responsável por compras ou devo falar com outro colega?`,
          li: `Olá ${firstName}, acompanho o trabalho da ${company} em ${prod}. Enviei uma nota rápida por e-mail; será um prazer conectar por aqui também.`,
          ig,
          fb,
          phone: `Olá ${firstName}, aqui é [Seu Nome] da ${brand}. Enviei um e-mail curto sobre ${prod} para a ${company} e liguei rapidamente para confirmar quem cuida das compras.`,
        };
      case 'nl':
        return {
          wa: `Hoi ${firstName}, kort bericht van ${brand} — ik heb een korte mail gestuurd over ${prod} voor ${company}. Ben jij de juiste persoon voor inkoop?`,
          li: `Hoi ${firstName}, mooi om te zien wat ${company} doet met ${prod}. Ik stuurde een korte e-mail; leuk om ook hier te linken.`,
          ig,
          fb,
          phone: `Goedendag ${firstName}, u spreekt met [Uw Naam] van ${brand}. Ik heb een korte mail gestuurd over ${prod} voor ${company} en wilde even checken of inkoop via u loopt.`,
        };
      case 'sv':
        return {
          wa: `Hej ${firstName}, kort meddelande från ${brand} — jag skickade ett mejl med alternativ för ${prod} till ${company}. Är du rätt person för inköp eller bör jag kontakta någon kollega?`,
          li: `Hej ${firstName}, gillar verkligen ${company}s fokus på ${prod}. Skickade ett kort mejl; kopplar gärna upp mig här också!`,
          ig,
          fb,
          phone: `Hej ${firstName}, det här är [Ditt Namn] från ${brand}. Jag skickade ett kort mejl om ${prod} för ${company} och ville bara stämma av om inköp går via dig.`,
        };
      case 'ar':
        return {
          wa: `As-salamu alaykum ${firstName}, quick note from ${brand} — I sent a brief email with ${prod} options for ${company}. Are you the right person for sourcing or should I reach a colleague on your team?`,
          li: `As-salamu alaykum ${firstName} — noticed ${company}'s focus on ${prod}. Sent a short note to your inbox; happy to connect here if LinkedIn is easier!`,
          ig,
          fb,
          phone: `As-salamu alaykum ${firstName}, this is [Your Name] from ${brand}. I sent a short email regarding ${prod} for ${company} — just calling briefly to confirm the right sourcing contact.`,
        };
    }
  }

  if (isBoss) {
    return {
      wa: `Hi ${firstName}, quick note from ${brand} — we help brands like ${company} upgrade ${prod} with flexible trial MOQs and fast custom samples. Sent a short idea to your inbox; would it make sense to share a sample photo?`,
      li: `Hi ${firstName} — really like ${company}'s brand positioning around ${prod}. We work directly with founders/brand teams on custom runs and fast sampling. Happy to connect here!`,
      ig,
      fb,
      phone: `Hi ${firstName}, this is [Your Name] from ${brand}. I sent a brief note with custom ${prod} ideas for ${company} — just checking if you review new supplier options directly or prefer I coordinate with your buyer?`,
    };
  }

  return {
    wa: `Hi ${firstName}, quick note from ${brand} — I sent a brief email with ${prod} specs and tiered pricing for ${company}. Just wanted to check if you are the right person for sourcing or if I should reach someone else on your team?`,
    li: `Hi ${firstName} — noticed ${company}'s focus on ${prod}. Sent a short note to your inbox; happy to connect here if LinkedIn is easier!`,
    ig,
    fb,
    phone: `Hi ${firstName}, this is [Your Name] from ${brand}. I sent a short email regarding ${prod} for ${company} — just calling briefly to confirm whether sourcing goes through you or your purchasing colleague?`,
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
  onDisqualifyDone?: () => Promise<void>;
}

export function DailyBattleCard({
  info,
  draft,
  projectId,
  projectName,
  cardNumber,
  totalCards,
  canStep,
  nextCompanyName,
  onPrevCard,
  onNextCard,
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
  onDisqualifyDone,
}: DailyBattleCardProps): React.JSX.Element {
  const { t } = useI18n();
  const [rightTab, setRightTab] = React.useState<'toolkit' | 'intel'>('toolkit');
  const [activeTool, setActiveTool] = React.useState<HumanToolKey>(() => resolveDefaultTool(info.customer.mission));
  const [scriptCh, setScriptCh] = React.useState<'wa' | 'li' | 'ig' | 'fb' | 'phone'>('wa');
  const [checkedActions, setCheckedActions] = React.useState<string[]>([]);
  const [scriptRole, setScriptRole] = React.useState<ScriptRole>('buyer');
  const [scriptLang, setScriptLang] = React.useState<ScriptLang>('en');
  const [contactMode, setContactMode] = React.useState<'primary' | 'secondary'>('primary');
  const [showAltContacts, setShowAltContacts] = React.useState(false);
  const [enrichName, setEnrichName] = React.useState('');
  const [enrichTitle, setEnrichTitle] = React.useState('');
  const [enrichEmail, setEnrichEmail] = React.useState('');
  const [enrichSocial, setEnrichSocial] = React.useState('');
  const [savingContact, setSavingContact] = React.useState(false);
  const [lookingUpContact, setLookingUpContact] = React.useState(false);
  const [disqualifying, setDisqualifying] = React.useState(false);
  const [editingProfile, setEditingProfile] = React.useState(false);
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileForm, setProfileForm] = React.useState({
    name: '',
    title: '',
    company: '',
    email: '',
    phone: '',
    whatsapp: '',
    linkedin: '',
    instagram: '',
    website: '',
    country: '',
    industry: '',
    grade: '',
    address: '',
    interestedProducts: '',
    expectedQuantity: '',
    moq: '',
    targetPrice: '',
    notes: '',
    requirementNotes: '',
  });

  React.useEffect(() => {
    setRightTab('toolkit');
    setActiveTool(resolveDefaultTool(info.customer.mission));
    setScriptCh('wa');
    setCheckedActions([]);
    setScriptRole('buyer');
    setScriptLang('en');
    setContactMode(info.customer.email && !info.customer.isGenericEmail ? 'secondary' : 'primary');
    setShowAltContacts(false);
    setEditingProfile(false);
    setEnrichName('');
    setEnrichTitle('');
    setEnrichEmail('');
    setEnrichSocial('');
  }, [info.task.id, info.customer.mission, info.customer.email, info.customer.isGenericEmail]);

  const openProfileEditor = () => {
    setProfileForm({
      name: info.customer.name ?? '',
      title: info.customer.title ?? '',
      company: info.customer.company ?? '',
      email: info.customer.email ?? '',
      phone: info.customer.phone ?? '',
      whatsapp: info.customer.whatsapp ?? '',
      linkedin: info.customer.linkedin ?? '',
      instagram: info.customer.instagram ?? '',
      website: info.customer.website ?? '',
      country: info.customer.country ?? '',
      industry: info.customer.industry ?? '',
      grade: info.customer.grade ?? '',
      address: info.customer.address ?? '',
      interestedProducts: info.customer.interestedProducts ?? '',
      expectedQuantity: info.customer.expectedQuantity ?? '',
      moq: info.customer.moq ?? '',
      targetPrice: info.customer.targetPrice ?? '',
      notes: info.customer.notes ?? '',
      requirementNotes: info.customer.requirementNotes ?? '',
    });
    setEditingProfile(true);
  };

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!profileForm.name.trim()) {
      toast.error('联系人姓名不能为空');
      return;
    }
    setSavingProfile(true);
    try {
      await apiPut(
        `/customers/${info.customer.id}`,
        {
          name: profileForm.name.trim(),
          title: profileForm.title.trim(),
          company: profileForm.company.trim(),
          email: profileForm.email.trim() || undefined,
          phone: profileForm.phone.trim(),
          whatsapp: profileForm.whatsapp.trim(),
          linkedin: profileForm.linkedin.trim(),
          instagram: profileForm.instagram.trim(),
          website: profileForm.website.trim(),
          country: profileForm.country.trim(),
          industry: profileForm.industry.trim(),
          grade: profileForm.grade.trim(),
          address: profileForm.address.trim(),
          interestedProducts: profileForm.interestedProducts.trim(),
          expectedQuantity: profileForm.expectedQuantity.trim(),
          moq: profileForm.moq.trim(),
          targetPrice: profileForm.targetPrice.trim(),
          notes: profileForm.notes.trim(),
          requirementNotes: profileForm.requirementNotes.trim(),
        },
        { headers: projectId ? { 'x-project-id': projectId } : undefined },
      );
      toast.success('客户档案已保存');
      setEditingProfile(false);
      await onCustomerUpdated?.();
    } catch (err) {
      toast.error(toErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const customer = info.customer;
  const mission: SalesWorkCoopMission = customer.mission ?? 'bespoke';
  const recommendedTool: HumanToolKey = resolveDefaultTool(mission);
  const mStyle = MISSION_STYLE[mission];
  const activeToolStyle = MISSION_STYLE[activeTool];
  const activeAnalysis: SalesWorkAnalysisSnapshot | null = aiState?.result ?? customer.latestAnalysis ?? null;
  const websiteHref = safeExternalUrl(customer.website);
  const linkedinHref = safeExternalUrl(customer.linkedin);
  const localClock = buyerLocalClock(customer.timezone, customer.country);
  const countryEntry = countryInfo(customer.country);
  const localLang = React.useMemo(() => detectLocalLanguage(customer.country), [customer.country]);
  const linkedInSearchHref = React.useMemo(
    () => buildLinkedInSearchUrl(customer.company || customer.name),
    [customer.company, customer.name],
  );
  const instagramHref = safeExternalUrl(
    customer.instagram?.startsWith('@') ? `https://instagram.com/${customer.instagram.slice(1)}` : customer.instagram,
  );
  const facebookHref = safeExternalUrl(customer.facebook);
  const hasSentEmail = Boolean(
    (customer.autoProgress?.currentStep ?? 0) > 0
      || (customer.recentLetters ?? []).some((l) => l.status === 'sent' || l.status === 'opened'),
  );
  const isCompleted = info.task.status === 'completed';
  const scripts = React.useMemo(
    () =>
      buildRescueScripts({
        contactName: customer.name,
        companyName: customer.company || customer.name,
        products: customer.interestedProducts,
        projectName: projectName || '',
        role: scriptRole,
        lang: localLang ? scriptLang : 'en',
        localLang,
        hasSentEmail,
      }),
    [customer.name, customer.company, customer.interestedProducts, projectName, scriptRole, scriptLang, localLang, hasSentEmail],
  );

  const copyText = (text: string, label?: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => toast.success(label ? `${t('battleCard.copied')}：${label}` : t('battleCard.copied')),
      () => toast.error('复制失败'),
    );
  };

  const handleOpenWhatsApp = () => {
    const text = scripts.wa;
    const digits = extractPhoneDigits(customer.whatsapp) || extractPhoneDigits(customer.phone);
    void navigator.clipboard?.writeText(text).catch(() => {});
    if (!draft.checks.includes('signals')) {
      onEdit({ checks: [...draft.checks, 'signals'] });
    }
    if (digits) {
      window.open(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      toast.success('已打开 WhatsApp 并带入话术');
    } else {
      window.open('https://web.whatsapp.com', '_blank', 'noopener,noreferrer');
      toast.info('当前客户未填手机号，已复制话术，请在 WhatsApp 中粘贴发送');
    }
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
    return [...letters, ...followUps].sort((a, b) => b.at - a.at).slice(0, 8);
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
    const trimmedEmail = enrichEmail.trim();
    const trimmedName = enrichName.trim();
    const trimmedTitle = enrichTitle.trim();
    const trimmedSocial = enrichSocial.trim();
    const isLinkedIn = /linkedin\.com/i.test(trimmedSocial);

    if (contactMode === 'secondary') {
      if (!trimmedEmail) {
        toast.info('添加第 2 位关键人时请填写对方工作邮箱');
        return;
      }
      setSavingContact(true);
      try {
        await apiPost(
          `/sales-work/${info.task.id}/synergy`,
          {
            action: 'add_contact',
            mode: 'secondary',
            ...(trimmedName ? { name: trimmedName } : {}),
            email: trimmedEmail,
            ...(trimmedTitle ? { title: trimmedTitle } : {}),
            roleCategory: /(founder|ceo|owner|director|brand|head)/i.test(trimmedTitle) ? 'brand' : 'procurement',
            ...(trimmedSocial ? (isLinkedIn ? { linkedin: trimmedSocial } : { whatsapp: trimmedSocial }) : {}),
          },
          { headers: projectId ? { 'x-project-id': projectId } : undefined },
        );
        toast.success('已添加第 2 位关键联系人（原主联系人已保留）');
        if (!draft.checks.includes('profile')) {
          onEdit({ checks: [...draft.checks, 'profile'] });
        }
        setEnrichName('');
        setEnrichTitle('');
        setEnrichEmail('');
        setEnrichSocial('');
        setShowAltContacts(true);
        await onCustomerUpdated();
      } catch (error) {
        toast.error(toErrorMessage(error, t('daily.error')));
      } finally {
        setSavingContact(false);
      }
      return;
    }

    const payload: Record<string, string> = {};
    if (trimmedName) payload.name = trimmedName;
    if (trimmedTitle) payload.title = trimmedTitle;
    if (trimmedEmail) payload.email = trimmedEmail;
    if (trimmedSocial) {
      if (isLinkedIn) payload.linkedin = trimmedSocial;
      else payload.whatsapp = trimmedSocial;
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

  async function handleDisqualify() {
    if (disqualifying || busy || isCompleted) return;
    setDisqualifying(true);
    try {
      const reason = draft.note.trim() || '人工核实不对口，已停止自动开发';
      await apiPost(
        `/sales-work/${info.task.id}/synergy`,
        { action: 'disqualify', reason },
        { headers: projectId ? { 'x-project-id': projectId } : undefined },
      );
      toast.success(t('coop.disqualifyDone'));
      if (onDisqualifyDone) await onDisqualifyDone();
      else await onCustomerUpdated();
    } catch (error) {
      toast.error(toErrorMessage(error, t('daily.error')));
    } finally {
      setDisqualifying(false);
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

  const dealStageIdx = resolveDealStageIndex(customer.status || 'pending', quotationsCount, lettersCount);
  const stageLabel = CUSTOMER_STAGE_LABEL[customer.status || 'pending'] ?? '待开发';
  const plannedLabel = formatPlannedDayLabel(info.task.plannedDay, today, localClock?.time);
  const potentialLabel = customer.grade
    ? `${customer.grade} 级`
    : mission === 'closing'
      ? '高意向'
      : mission === 'bespoke'
        ? '高潜力'
        : '重点跟进';

  const primaryTitle = customer.company?.trim() || customer.name?.trim() || '';
  const contactNameTrimmed = customer.name?.trim() || '';
  const showContactInSubtitle =
    Boolean(contactNameTrimmed) &&
    contactNameTrimmed.toLowerCase() !== primaryTitle.toLowerCase();
  const hasSubtitle = Boolean(showContactInSubtitle || customer.title?.trim() || customer.industry?.trim());

  const heroTags = React.useMemo(() => {
    const tags: string[] = [];
    const industryTrim = customer.industry?.trim();
    if (customer.interestedProducts?.trim()) {
      const firstProd = customer.interestedProducts.split(/[，,;；/]/)[0]?.trim();
      if (firstProd && firstProd !== industryTrim) tags.push(firstProd);
    }
    if (customer.grade?.trim()) tags.push(`${customer.grade.trim()} 级`);
    for (const focus of customer.focusTags ?? []) {
      if (tags.length >= 3) break;
      if (focus && !tags.includes(focus)) tags.push(focus);
    }
    return tags.slice(0, 3);
  }, [customer.industry, customer.interestedProducts, customer.grade, customer.focusTags]);

  const hasHeroMetaRow = Boolean(countryEntry || customer.country || localClock || heroTags.length > 0);
  const formattedCardNum = String(cardNumber).padStart(2, '0');

  return (
    <div className="daily-luxury-shell min-w-0" data-testid="daily-battle-card-body">
      {/* Plan A — Minimal Editorial White Hero Card with Top Theme Accent Bar */}
      <div className="deck-stage px-3.5 pt-3.5 sm:px-5 sm:pt-5" data-testid="daily-3d-deck-stage">
        <div key={info.task.id} className="deck-3d-hero">
          <div className="deck-hero-accent-bar" aria-hidden />

          {/* Top Identity Row + Inline Stepper & View Customer Actions */}
          <div className="flex flex-wrap items-start justify-between gap-4 px-4 pb-4 pt-4 sm:px-6 sm:pb-4 sm:pt-5">
            <div className="flex min-w-0 flex-1 items-start gap-3.5">
              <div
                className="deck-hero-avatar flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold tracking-tight select-none"
                aria-hidden
              >
                {getCustomerInitials(primaryTitle)}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="break-words text-lg font-bold tracking-tight text-foreground sm:text-[1.25rem] sm:leading-7">
                    {primaryTitle}
                  </h2>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                      mStyle.pill,
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full', mStyle.dot)} aria-hidden />
                    {t(`coop.mission.${mission}`)}
                  </span>
                  {isCompleted ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-status-developed/25 bg-status-developed/10 px-2.5 py-0.5 text-[11px] font-semibold text-status-developed">
                      <CheckCircle2 className="h-3 w-3" aria-hidden />
                      {t('daily.completed')}
                    </span>
                  ) : (
                    <WorkStatusBadge status={info.task.status} surface="light" />
                  )}
                </div>

                {hasSubtitle ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {showContactInSubtitle ? (
                      <strong className="font-medium text-foreground">{contactNameTrimmed}</strong>
                    ) : null}
                    {customer.title?.trim()
                      ? `${showContactInSubtitle ? ' · ' : ''}${customer.title.trim()}`
                      : ''}
                    {customer.industry?.trim()
                      ? `${showContactInSubtitle || customer.title?.trim() ? ' · ' : ''}${customer.industry.trim()}`
                      : ''}
                  </p>
                ) : null}

                {hasHeroMetaRow ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {countryEntry || customer.country || localClock ? (
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                          localClock?.working
                            ? 'border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-800 dark:text-emerald-300'
                            : 'border-border bg-surface/75 text-foreground/85',
                        )}
                      >
                        <CountryFlag value={customer.country} />
                        <span>{countryEntry?.name || customer.country || ''}</span>
                        {localClock ? (
                          <>
                            <span className="opacity-45">·</span>
                            <span className="tabular-nums">{localClock.time}</span>
                            {localClock.working ? (
                              <>
                                <span
                                  className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.2)]"
                                  aria-label={t('battleCard.workingHours')}
                                />
                                <span>此刻上班</span>
                              </>
                            ) : null}
                          </>
                        ) : null}
                      </span>
                    ) : null}
                    {heroTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex max-w-[220px] truncate rounded-full border border-border/85 bg-surface/75 px-2.5 py-0.5 text-[11px] font-medium text-foreground/85"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Top-Right Compact Stepper (< 01 / 15 >) + View Customer */}
            <div className="flex shrink-0 items-center gap-2">
              <div className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-border bg-card shadow-xs">
                <button
                  type="button"
                  disabled={!canStep}
                  onClick={onPrevCard}
                  aria-label={t('battleCard.prevCard')}
                  title={t('battleCard.prevCard')}
                  className="inline-flex h-full w-7 items-center justify-center text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
                </button>
                <span className="inline-flex h-full items-center border-x border-border/80 px-2.5 text-[11.5px] font-semibold tabular-nums text-foreground">
                  {formattedCardNum} / {totalCards}
                </span>
                <button
                  type="button"
                  disabled={!canStep}
                  onClick={onNextCard}
                  aria-label={t('battleCard.nextCard')}
                  title={nextCompanyName ? `${t('battleCard.nextCard')}：${nextCompanyName}` : t('battleCard.nextCard')}
                  className="inline-flex h-full w-7 items-center justify-center text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:opacity-35"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>

              <Link
                to={customerDetailPath(info.task.customerId)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground shadow-xs transition-colors hover:border-foreground/50 hover:bg-surface"
              >
                <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                <span>{t('daily.customer')}</span>
              </Link>
            </div>
          </div>

          {/* Clean Light Footer Band: 3 Key Metrics + Crisp 5-Stage Progress */}
          <div className="deck-hero-foot grid gap-3.5 border-t border-border/70 px-4 py-3 sm:px-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-center">
            <div className="grid grid-cols-3 gap-2 sm:divide-x sm:divide-border/75">
              <div className="min-w-0 sm:pr-3">
                <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Target className="h-3 w-3 shrink-0" aria-hidden />
                  <span>当前阶段</span>
                </p>
                <p className="mt-0.5 truncate text-[13px] font-bold text-foreground">{stageLabel}</p>
              </div>
              <div className="min-w-0 sm:px-3">
                <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Calendar className="h-3 w-3 shrink-0" aria-hidden />
                  <span>计划跟进</span>
                </p>
                <p className="mt-0.5 truncate text-[13px] font-bold tabular-nums text-foreground">{plannedLabel}</p>
              </div>
              <div className="min-w-0 sm:pl-3">
                <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <BarChart3 className="h-3 w-3 shrink-0" aria-hidden />
                  <span>客户潜力</span>
                </p>
                <p className="mt-0.5 truncate text-[13px] font-bold text-foreground">{potentialLabel}</p>
              </div>
            </div>

            <div className="relative flex items-center justify-between pt-0.5 lg:pl-4 lg:pt-0" aria-label="商机推进阶段">
              <div
                className="pointer-events-none absolute left-5 right-5 top-[10px] h-[2px] bg-border/85 lg:left-9"
                aria-hidden
              />
              {DEAL_STAGES.map((label, idx) => {
                const reached = idx < dealStageIdx;
                const current = idx === dealStageIdx;
                return (
                  <div key={label} className="relative z-10 flex flex-col items-center gap-1.5">
                    <span
                      className={cn(
                        'flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 transition-all',
                        current
                          ? 'deck-stage-dot-current'
                          : reached
                            ? 'deck-stage-dot-reached'
                            : 'border-border bg-card',
                      )}
                    >
                      {reached ? (
                        <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden />
                      ) : current ? (
                        <span className="deck-stage-dot-core h-1.5 w-1.5 rounded-full" />
                      ) : null}
                    </span>
                    <span
                      className={cn(
                        'whitespace-nowrap text-[11px] leading-none',
                        current
                          ? 'deck-stage-label-current font-bold'
                          : reached
                            ? 'font-medium text-foreground/75'
                            : 'text-muted-foreground',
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

      {/* Main 2-Card Floating Action Workbench */}
      <div className="grid min-w-0 gap-4 p-3.5 sm:p-5 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        {/* LEFT LUXURY WHITE CARD: Complete Customer Dossier, Contact Channels, Commercial Specs & Dual Timeline */}
        <div className="daily-luxury-card flex min-w-0 flex-col gap-4 p-4 sm:p-5">
          {info.task.reviewRequired ? (
            <p role="status" className="rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-xs leading-5 text-rose-800 dark:text-rose-200">
              <strong>{t('daily.review')}</strong> · {t('daily.reviewHint')}
            </p>
          ) : null}

          {/* Complete Customer Profile Header + Inline Quick Edit */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">客户完整档案 · {t('battleCard.reachTitle')}</p>
              {!editingProfile ? (
                <button
                  type="button"
                  onClick={openProfileEditor}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-surface/70 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:bg-card hover:text-foreground"
                >
                  <Pencil className="h-3 w-3" aria-hidden />
                  就地编辑档案
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" aria-hidden />
                  取消
                </button>
              )}
            </div>

            {editingProfile ? (
              <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-2.5 rounded-xl border border-border bg-surface/40 p-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">联系人姓名 *</label>
                    <Input className="h-8 text-xs" value={profileForm.name} onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">职位</label>
                    <Input className="h-8 text-xs" value={profileForm.title} onChange={(e) => setProfileForm((p) => ({ ...p, title: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">公司名称</label>
                    <Input className="h-8 text-xs" value={profileForm.company} onChange={(e) => setProfileForm((p) => ({ ...p, company: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">邮箱</label>
                    <Input className="h-8 text-xs" type="email" value={profileForm.email} onChange={(e) => setProfileForm((p) => ({ ...p, email: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">电话</label>
                    <Input className="h-8 text-xs" value={profileForm.phone} onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">WhatsApp</label>
                    <Input className="h-8 text-xs" value={profileForm.whatsapp} onChange={(e) => setProfileForm((p) => ({ ...p, whatsapp: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">官网</label>
                    <Input className="h-8 text-xs" value={profileForm.website} onChange={(e) => setProfileForm((p) => ({ ...p, website: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">LinkedIn</label>
                    <Input className="h-8 text-xs" value={profileForm.linkedin} onChange={(e) => setProfileForm((p) => ({ ...p, linkedin: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">Instagram</label>
                    <Input className="h-8 text-xs" value={profileForm.instagram} onChange={(e) => setProfileForm((p) => ({ ...p, instagram: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">国家 / 地区</label>
                    <Input className="h-8 text-xs" value={profileForm.country} onChange={(e) => setProfileForm((p) => ({ ...p, country: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">所属行业</label>
                    <Input className="h-8 text-xs" value={profileForm.industry} onChange={(e) => setProfileForm((p) => ({ ...p, industry: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">客户等级 (A/B/C)</label>
                    <Input className="h-8 text-xs" value={profileForm.grade} onChange={(e) => setProfileForm((p) => ({ ...p, grade: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">意向品类 / 产品</label>
                    <Input className="h-8 text-xs" value={profileForm.interestedProducts} onChange={(e) => setProfileForm((p) => ({ ...p, interestedProducts: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">预计采购量</label>
                    <Input className="h-8 text-xs" value={profileForm.expectedQuantity} onChange={(e) => setProfileForm((p) => ({ ...p, expectedQuantity: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">关注起订量 (MOQ)</label>
                    <Input className="h-8 text-xs" value={profileForm.moq} onChange={(e) => setProfileForm((p) => ({ ...p, moq: e.target.value }))} />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10.5px] text-muted-foreground">目标价</label>
                    <Input className="h-8 text-xs" value={profileForm.targetPrice} onChange={(e) => setProfileForm((p) => ({ ...p, targetPrice: e.target.value }))} />
                  </div>
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] text-muted-foreground">公司地址</label>
                  <Input className="h-8 text-xs" value={profileForm.address} onChange={(e) => setProfileForm((p) => ({ ...p, address: e.target.value }))} />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] text-muted-foreground">背景备注</label>
                  <Textarea className="min-h-16 text-xs" value={profileForm.notes} onChange={(e) => setProfileForm((p) => ({ ...p, notes: e.target.value }))} />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10.5px] text-muted-foreground">采购需求补充</label>
                  <Textarea className="min-h-14 text-xs" value={profileForm.requirementNotes} onChange={(e) => setProfileForm((p) => ({ ...p, requirementNotes: e.target.value }))} />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <Button type="button" variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={() => setEditingProfile(false)}>
                    取消
                  </Button>
                  <Button type="submit" size="sm" className="h-7 px-3 text-xs" loading={savingProfile}>
                    <Save className="h-3 w-3" aria-hidden />
                    保存档案
                  </Button>
                </div>
              </form>
            ) : (
              <>
                {/* Structured Basic Info Grid — no need to click "View Customer" and navigate back */}
                <dl className="mb-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-xl border border-border/75 bg-surface/35 px-3 py-2.5 text-[11.5px]">
                  <div className="min-w-0">
                    <dt className="text-[10px] text-muted-foreground">联系人 / 职位</dt>
                    <dd className="truncate font-medium text-foreground">
                      {customer.name || '未填写'}{customer.title ? ` · ${customer.title}` : ''}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] text-muted-foreground">公司 / 行业</dt>
                    <dd className="truncate font-medium text-foreground">
                      {[customer.company, customer.industry].filter(Boolean).join(' · ') || '未填写'}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] text-muted-foreground">等级 / 优先级</dt>
                    <dd className="truncate font-medium text-foreground">
                      {customer.grade ? `${customer.grade} 级` : '未分级'}
                      {customer.priority ? ` · ${customer.priority === 'high' ? '高优先' : customer.priority === 'low' ? '低优先' : '中优先'}` : ''}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] text-muted-foreground">来源 / 最近联系</dt>
                    <dd className="truncate font-medium text-foreground">
                      {customer.leadSource || '常规导入'}
                      {customer.lastContactAt ? ` · ${formatShortDateTime(customer.lastContactAt)}` : ''}
                    </dd>
                  </div>
                  {customer.address ? (
                    <div className="col-span-2 min-w-0">
                      <dt className="text-[10px] text-muted-foreground">公司地址</dt>
                      <dd className="break-words font-medium text-foreground">{customer.address}</dd>
                    </div>
                  ) : null}
                  {customer.focusTags && customer.focusTags.length > 0 ? (
                    <div className="col-span-2 flex flex-wrap gap-1 pt-0.5">
                      {customer.focusTags.map((tag) => (
                        <span key={tag} className="rounded-full border border-border/80 bg-card px-2 py-0.5 text-[10.5px] font-medium text-foreground/85">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </dl>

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
                  {customer.isGenericEmail ? <span className="text-[10px] font-semibold">(公共邮箱)</span> : null}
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

              {instagramHref ? (
                <a
                  href={instagramHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface/60 px-2.5 py-1.5 text-xs text-foreground hover:border-[#E1306C]/50 hover:bg-card"
                >
                  <InstagramIcon className="h-3.5 w-3.5" />
                  <span>Instagram</span>
                  <ExternalLink className="h-3 w-3 text-muted-foreground" aria-hidden />
                </a>
              ) : null}

              {facebookHref ? (
                <a
                  href={facebookHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface/60 px-2.5 py-1.5 text-xs text-foreground hover:border-[#1877F2]/50 hover:bg-card"
                >
                  <FacebookIcon className="h-3.5 w-3.5" />
                  <span>Facebook</span>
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

            {customer.notes?.trim() ? (
              <div className="mt-2.5 rounded-lg border border-border/75 bg-surface/40 px-3 py-2 text-xs">
                <p className="text-[10.5px] font-semibold text-muted-foreground">客户背景备注</p>
                <p className="mt-0.5 whitespace-pre-wrap break-words leading-5 text-foreground/90">{customer.notes}</p>
              </div>
            ) : null}
              </>
            )}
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
            {customer.quotations && customer.quotations.length > 0 ? (
              <ul className="mt-2 space-y-1">
                {customer.quotations.slice(0, 3).map((q) => (
                  <li key={q.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface/35 px-2.5 py-1.5 text-[11.5px]">
                    <span className="truncate font-medium text-foreground">
                      <ReceiptText className="mr-1 inline h-3 w-3 text-amber-600" aria-hidden />
                      {q.quotationNo}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {q.currency} {Number(q.totalAmount ?? 0).toLocaleString()} · {q.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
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
          {/* Compact Theme-Matched Auto x Human Synergy Strip + 3-Step Rhythm Indicator */}
          <div
            className="daily-synergy-strip grid gap-2.5 rounded-xl border px-3 py-2.5 text-xs sm:grid-cols-2"
            data-testid="battle-card-coop-banner"
          >
            <div className="flex items-start gap-2 min-w-0">
              <Bot className="daily-synergy-accent mt-0.5 h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <p className="daily-synergy-accent text-[10.5px] font-semibold opacity-85">{t('coop.autoLabel')}</p>
                  {customer.autoProgress ? (
                    <div className="flex items-center gap-1" aria-label="自动开发进度">
                      {[1, 2, 3].map((step) => {
                        const reached = step <= (customer.autoProgress?.currentStep ?? 0);
                        return (
                          <span
                            key={step}
                            className={cn(
                              'inline-flex h-4 items-center rounded-full px-1.5 text-[9.5px] font-semibold tabular-nums',
                              customer.autoProgress?.paused
                                ? 'bg-muted text-muted-foreground'
                                : reached
                                  ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-border/60 text-muted-foreground/80',
                            )}
                          >
                            第{step}封
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
                <p className="mt-0.5 leading-5 text-foreground/90">
                  {customer.autoProgress?.timingHint || customer.coop?.autoSummary || t('daily.autoWaiting')}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2 min-w-0 border-t border-border/60 pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
              <UserCheck className="daily-synergy-accent mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <div className="min-w-0">
                <p className="daily-synergy-accent text-[10.5px] font-semibold">{t('coop.humanLabel')}</p>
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

          {/* 2-Tab Right Workspace: Follow-up Tools (non-cold-email human work) | Customer Brief */}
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
              </div>

              <Button
                variant="outline"
                size="sm"
                className="daily-medallion mb-1.5 h-7 px-2.5 text-xs hover:opacity-90"
                loading={aiState?.loading}
                disabled={isCompleted}
                onClick={() => {
                  setRightTab('intel');
                  void onRunAi();
                }}
              >
                {!aiState?.loading ? <Sparkles className="h-3 w-3" aria-hidden /> : null}
                {t('daily.ai')}
              </Button>
            </div>

            <div className="pt-3 space-y-2.5" data-testid="battle-card-mission-toolkit">
              {rightTab === 'toolkit' ? (
                <>
                {/* 3 Non-Cold-Email Human Tools: Social Icebreaker | Find Decision-Maker | Advance Quote */}
                <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="跟进工具切换">
                  {(
                    [
                      ['cross_channel', '社媒破冰'],
                      ['gatekeeper', '找采购负责人'],
                      ['closing', '推进报价'],
                    ] as const
                  ).map(([toolKey, label]) => {
                    const selected = activeTool === toolKey;
                    const recommended = recommendedTool === toolKey;
                    return (
                      <button
                        key={toolKey}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setActiveTool(toolKey)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                          selected
                            ? 'border-foreground bg-foreground text-background shadow-xs'
                            : 'border-border/80 bg-surface/65 text-muted-foreground hover:border-foreground/35 hover:bg-card hover:text-foreground',
                        )}
                      >
                        {recommended ? (
                          <span
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              selected ? 'bg-emerald-400' : 'bg-emerald-500',
                            )}
                            aria-hidden
                          />
                        ) : null}
                        <span>{label}</span>
                        {recommended ? (
                          <span
                            className={cn(
                              'text-[10px] font-normal',
                              selected ? 'text-background/75' : 'text-emerald-700 dark:text-emerald-400',
                            )}
                          >
                            推荐
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {activeTool === 'cross_channel' ? (
                  <div className={cn('rounded-lg border p-3', activeToolStyle.box)}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className={cn('text-xs font-semibold', activeToolStyle.accent)}>{t('coop.crossTitle')}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <a
                          href={linkedInSearchHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] font-medium text-foreground/90 transition-colors hover:border-[#0A66C2]/60 hover:text-[#0A66C2]"
                        >
                          <LinkedInIcon className="h-3 w-3" />
                          <span>{t('coop.searchLinkedIn')}</span>
                        </a>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            const chLabel =
                              scriptCh === 'wa' ? 'WhatsApp'
                              : scriptCh === 'li' ? 'LinkedIn'
                              : scriptCh === 'ig' ? 'Instagram'
                              : scriptCh === 'fb' ? 'Facebook'
                              : '电话开场';
                            copyText(scripts[scriptCh], chLabel);
                            if (!draft.checks.includes('signals')) onEdit({ checks: [...draft.checks, 'signals'] });
                          }}
                        >
                          <Copy className="h-3 w-3" aria-hidden />
                          {t('coop.copyScript')}
                        </Button>
                      </div>
                    </div>

                    {/* Channel + Role + Country-Adapted Language Switchers */}
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            ['wa', 'WhatsApp'],
                            ['li', 'LinkedIn'],
                            ['ig', 'Instagram'],
                            ['fb', 'Facebook'],
                            ['phone', '30秒电话'],
                          ] as const
                        ).map(([ch, label]) => {
                          const active = scriptCh === ch;
                          const activeCls =
                            ch === 'wa'
                              ? 'border-[#16a34a] bg-[#16a34a] text-white'
                              : ch === 'li'
                                ? 'border-[#0A66C2] bg-[#0A66C2] text-white'
                                : ch === 'ig'
                                  ? 'border-[#E1306C] bg-[#E1306C] text-white'
                                  : ch === 'fb'
                                    ? 'border-[#1877F2] bg-[#1877F2] text-white'
                                    : 'border-foreground bg-foreground text-background';
                          return (
                            <button
                              key={ch}
                              type="button"
                              onClick={() => setScriptCh(ch)}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors',
                                active
                                  ? activeCls
                                  : 'border-border bg-card text-foreground/85 hover:border-foreground/40 hover:text-foreground',
                              )}
                            >
                              {ch === 'wa' ? (
                                <WhatsAppIcon monochrome={active} className="h-3.5 w-3.5" />
                              ) : ch === 'li' ? (
                                <LinkedInIcon monochrome={active} className="h-3.5 w-3.5" />
                              ) : ch === 'ig' ? (
                                <InstagramIcon monochrome={active} className="h-3.5 w-3.5" />
                              ) : ch === 'fb' ? (
                                <FacebookIcon monochrome={active} className="h-3.5 w-3.5" />
                              ) : (
                                <Phone className="h-3 w-3 shrink-0" aria-hidden />
                              )}
                              <span>{label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        <div className="inline-flex rounded-md border border-border bg-card p-0.5 text-[10.5px]">
                          {(
                            [
                              ['buyer', 'coop.roleBuyer'],
                              ['boss', 'coop.roleBoss'],
                            ] as const
                          ).map(([roleKey, labelKey]) => (
                            <button
                              key={roleKey}
                              type="button"
                              onClick={() => setScriptRole(roleKey)}
                              className={cn(
                                'rounded px-1.5 py-0.5 font-medium transition-colors',
                                scriptRole === roleKey
                                  ? 'bg-foreground text-background'
                                  : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {t(labelKey)}
                            </button>
                          ))}
                        </div>
                        {localLang ? (
                          <div className="inline-flex rounded-md border border-border bg-card p-0.5 text-[10.5px]">
                            <button
                              type="button"
                              onClick={() => setScriptLang('en')}
                              className={cn(
                                'rounded px-1.5 py-0.5 font-medium transition-colors',
                                scriptLang === 'en'
                                  ? 'bg-foreground text-background'
                                  : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {t('coop.langEn')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setScriptLang('local')}
                              className={cn(
                                'rounded px-1.5 py-0.5 font-medium transition-colors',
                                scriptLang === 'local'
                                  ? 'bg-foreground text-background'
                                  : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {localLang.label}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="rounded-md border border-border/80 bg-card px-3 py-2 text-xs leading-6 text-foreground">
                      {scripts[scriptCh]}
                    </div>

                    {scriptCh === 'wa' ? (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-muted-foreground">
                          {extractPhoneDigits(customer.whatsapp) || extractPhoneDigits(customer.phone)
                            ? '点击直接唤起 WhatsApp 并自动填入上方话术'
                            : '点击复制话术并打开 WhatsApp 网页版'}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 bg-[#16a34a] px-2.5 text-xs text-white hover:bg-[#15803d]"
                          data-testid="battle-card-open-whatsapp"
                          onClick={handleOpenWhatsApp}
                        >
                          <WhatsAppIcon monochrome className="h-3.5 w-3.5" />
                          {t('coop.openWhatsApp')}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : activeTool === 'gatekeeper' ? (
                  <form onSubmit={(e) => void handleSaveDecisionMaker(e)} className={cn('rounded-lg border p-3', activeToolStyle.box)}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className={cn('text-xs font-semibold', activeToolStyle.accent)}>{t('coop.gateTitle')}</p>
                        <div className="inline-flex rounded-md border border-border bg-card p-0.5 text-[10.5px]">
                          <button
                            type="button"
                            onClick={() => setContactMode('primary')}
                            className={cn(
                              'rounded px-2 py-0.5 font-medium transition-colors',
                              contactMode === 'primary'
                                ? 'bg-foreground text-background'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {t('coop.contactModePrimary')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setContactMode('secondary')}
                            className={cn(
                              'inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors',
                              contactMode === 'secondary'
                                ? 'bg-foreground text-background'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            <UserPlus className="h-3 w-3" aria-hidden />
                            {t('coop.contactModeSecondary')}
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <a
                          href={linkedInSearchHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] font-medium text-foreground/90 transition-colors hover:border-[#0A66C2]/60 hover:text-[#0A66C2]"
                        >
                          <LinkedInIcon className="h-3 w-3" />
                          <span>{t('coop.searchLinkedIn')}</span>
                        </a>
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
                        placeholder={contactMode === 'secondary' ? '第 2 位关键人工作邮箱（必填）' : t('coop.gateEmailPh')}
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
                      <span className="text-[11px] text-muted-foreground">
                        {contactMode === 'secondary'
                          ? '将作为第 2 位关键人存入备选联系人，不覆盖原采购邮箱'
                          : '保存后将直接更新主联系人，后续自动开发信将发给新邮箱'}
                      </span>
                      <Button type="submit" size="sm" className="h-7 text-xs" loading={savingContact} data-testid="coop-gate-save">
                        {t('coop.gateSave')}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className={cn('rounded-lg border p-3', activeToolStyle.box)}>
                    <p className={cn('mb-1 text-xs font-semibold', activeToolStyle.accent)}>{t('coop.closeTitle')}</p>
                    <p className="mb-2.5 text-xs leading-5 text-muted-foreground">
                      {customer.coop?.humanGuidance || '直接推进报价确认、打样、交期或商务条款沟通。'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm" className="h-8 text-xs">
                        <Link to={`${ROUTES.quotations}?customerId=${customer.id}`}>
                          <ReceiptText className="h-3.5 w-3.5" aria-hidden />
                          {t('coop.closeOpenQuotes')}
                        </Link>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 bg-card text-xs"
                        onClick={handleOpenWhatsApp}
                      >
                        <WhatsAppIcon className="h-3.5 w-3.5" />
                        {t('coop.openWhatsApp')}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Clear Actionable Human Daily Checklist (replaces unnecessary "本项目常用介绍素材" block) */}
                <div className="rounded-lg border border-border/75 bg-surface/35 px-3 py-2.5" data-testid="battle-card-human-checklist">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <p className="text-[11.5px] font-semibold text-foreground">今日人工动作清单（做完打勾，自动汇总到下方记录）</p>
                    <span className="text-[10.5px] tabular-nums text-muted-foreground">
                      已打勾 {checkedActions.length} / 5
                    </span>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {(
                      [
                        {
                          id: 'research',
                          label: '客户官网 / 主推产品线进一步背调',
                          href: websiteHref,
                          hrefLabel: '看官网',
                          checkKey: 'profile' as SalesWorkCheck,
                        },
                        {
                          id: 'ig_fb',
                          label: '去 Instagram / Facebook 关注、点赞或留言互动',
                          href: instagramHref || facebookHref,
                          hrefLabel: instagramHref ? '去 IG' : facebookHref ? '去 FB' : undefined,
                          checkKey: 'signals' as SalesWorkCheck,
                        },
                        {
                          id: 'linkedin',
                          label: '去 LinkedIn 搜采购负责人 / 创始人建联',
                          href: linkedinHref || linkedInSearchHref,
                          hrefLabel: '搜采购',
                          checkKey: 'signals' as SalesWorkCheck,
                        },
                        {
                          id: 'social_dm',
                          label: hasSentEmail ? '发 WhatsApp / 社媒提醒查收已发邮件' : '发 WhatsApp / 社媒首次破冰消息',
                          href: null,
                          hrefLabel: undefined,
                          checkKey: 'approach' as SalesWorkCheck,
                        },
                        {
                          id: 'enrich',
                          label: '核实直连采购邮箱或补充采购需求',
                          href: null,
                          hrefLabel: undefined,
                          checkKey: 'fit' as SalesWorkCheck,
                        },
                      ]
                    ).map((step) => {
                      const done = checkedActions.includes(step.id);
                      return (
                        <div
                          key={step.id}
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11px] transition-colors',
                            done
                              ? 'border-emerald-500/35 bg-emerald-500/[0.08] text-emerald-900 dark:text-emerald-200'
                              : 'border-border/75 bg-card text-foreground/90',
                          )}
                        >
                          <button
                            type="button"
                            disabled={busy || isCompleted}
                            onClick={() => {
                              const nextChecked = done
                                ? checkedActions.filter((x) => x !== step.id)
                                : [...checkedActions, step.id];
                              setCheckedActions(nextChecked);
                              if (!done) {
                                const nextChecks = draft.checks.includes(step.checkKey)
                                  ? draft.checks
                                  : [...draft.checks, step.checkKey];
                                const line = `✓ ${step.label}`;
                                const nextNote = draft.note.includes(line)
                                  ? draft.note
                                  : draft.note.trim()
                                    ? `${draft.note.trim()}\n${line}`
                                    : line;
                                onEdit({ checks: nextChecks, note: nextNote });
                              }
                            }}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            <span
                              className={cn(
                                'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border text-[9px]',
                                done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-muted-foreground/50',
                              )}
                              aria-hidden
                            >
                              {done ? <Check className="h-2.5 w-2.5" /> : null}
                            </span>
                            <span className={cn('truncate', done && 'line-through opacity-80')}>{step.label}</span>
                          </button>
                          {step.href && step.hrefLabel ? (
                            <a
                              href={step.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="shrink-0 text-[10.5px] font-medium text-primary hover:underline"
                            >
                              {step.hrefLabel} ↗
                            </a>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
                </>
              ) : aiState?.loading ? (
                <p role="status" className="flex items-center gap-2 rounded-lg border border-border bg-surface p-3 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                  {t('daily.aiRunning')}
                </p>
              ) : aiState?.error ? (
                <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                  {aiState.error}
                </p>
              ) : activeAnalysis ? (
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
                      {(activeAnalysis.gaps.length ? activeAnalysis.gaps.slice(0, 3) : [{ text: '暂无明显待确认项' }]).map((g, i) => (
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
              )}
            </div>
          </div>

          {/* Human Action Bar (Primary = Log Follow-up; Reply/Quotation Email only, never cold outreach) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border/80 bg-surface/45 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                className="daily-theme-cta h-8 text-xs dark:bg-foreground dark:text-background"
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
                onClick={() => onOpenLetterDialog(false)}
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
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50',
                      checked
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-border/85 bg-card text-muted-foreground hover:border-foreground/35 hover:text-foreground',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border transition-colors',
                        checked
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-muted-foreground/40 bg-transparent',
                      )}
                      aria-hidden
                    >
                      {checked ? <Check className="h-2.5 w-2.5 stroke-[3]" /> : null}
                    </span>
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
                    className="rounded-md border border-border/80 bg-surface/75 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground/40 hover:bg-card hover:text-foreground disabled:opacity-50"
                  >
                    {t('battleCard.deferTomorrow')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => quickDefer(addDays(today, 3), t('battleCard.defer3d'))}
                    className="rounded-md border border-border/80 bg-surface/75 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground/40 hover:bg-card hover:text-foreground disabled:opacity-50"
                  >
                    {t('battleCard.defer3d')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => quickDefer(nextMonday(today), t('battleCard.deferNextMon'))}
                    className="rounded-md border border-border/80 bg-surface/75 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground/40 hover:bg-card hover:text-foreground disabled:opacity-50"
                  >
                    {t('battleCard.deferNextMon')}
                  </button>
                </div>
              ) : null}
            </div>

            {!isCompleted ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">快捷填入：</span>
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
                    className="rounded-md border border-border/80 bg-surface/75 px-2.5 py-0.5 text-[11px] font-medium text-foreground/80 transition-colors hover:border-foreground/40 hover:bg-card hover:text-foreground"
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
            <p className="text-[11px] text-muted-foreground">
              说明：「保存记录」用于暂存今日草稿；点击「完成，下一位」或快捷延后时，将<strong className="font-medium text-foreground">自动归档至该客户的「跟进记录」与「客户动态」</strong>，随时可查。
            </p>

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
                <>
                  <Button variant="outline" size="sm" disabled={busy || disqualifying} onClick={() => void onSave('save')}>
                    {t('daily.save')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    loading={disqualifying}
                    data-testid="battle-card-disqualify"
                    onClick={() => void handleDisqualify()}
                    className="border-rose-500/30 text-rose-700 hover:border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-800 dark:text-rose-300"
                  >
                    {!disqualifying ? <Ban className="h-3.5 w-3.5" aria-hidden /> : null}
                    {t('coop.disqualifyBtn')}
                  </Button>
                </>
              ) : null}
              <span className="text-[11px] text-muted-foreground">
                {hasUnsavedDraft ? t('daily.unsaved') : t('daily.savedAt', { time: formatShortDateTime(info.task.updatedAt) })}
              </span>
            </div>

            {!isCompleted ? (
              <Button
                size="sm"
                loading={busy}
                disabled={disqualifying}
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
