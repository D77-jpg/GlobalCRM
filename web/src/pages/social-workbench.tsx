import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Languages,
  Link2,
  Loader2,
  MonitorSmartphone,
  NotebookPen,
  PanelRightClose,
  PanelRightOpen,
  PauseCircle,
  ReceiptText,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { InstagramIcon, LinkedInIcon, WhatsAppIcon } from '@/components/common/brand-icons';
import { useWorkspacePage } from '@/components/workspace/workspace-context';
import {
  CUSTOMER_STATUS_LABEL,
  FOLLOW_UP_METHOD_LABEL,
  FOLLOW_UP_RESULT_LABEL,
  ROUTES,
  customerDetailPath,
} from '@/constants';
import { usePageTitle } from '@/hooks/use-ui';
import { apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { countryInfo } from '@/lib/country';
import {
  getDesktopBridge,
  type DesktopActiveChatEvent,
  type DesktopSocialPlatform,
  type DesktopTranslatorSettings,
} from '@/lib/desktop-bridge';
import { formatShortDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useProjectStore } from '@/store/project.store';
import type { CustomerStatus, FollowUpResult } from '@/types';

interface SocialMatchedDossier {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  whatsapp: string;
  instagram: string;
  linkedin: string;
  country: string;
  industry: string;
  grade: string;
  status: string;
  interestedProducts: string;
  moq: string;
  targetPrice: string;
  focusTags: string[];
  autoProgress: {
    currentStep: number;
    totalSteps: number;
    paused: boolean;
    pausedReason: string;
    enrollmentStatus: string;
  };
  quotations: { id: string; quotationNo: string; status: string; totalAmount: number; currency: string; createdAt: string }[];
  recentLetters: { id: string; subject: string; status: string; at: string; step: number | null; isAutomation: boolean }[];
  recentFollowUps: { id: string; method: string; result: string; content: string; followUpAt: string; nextFollowUpAt: string | null }[];
}

interface SocialCandidate {
  id: string;
  name: string;
  company: string;
  phone: string;
  whatsapp: string;
  country: string;
  grade: string;
  status: string;
}

const PLATFORMS: {
  id: DesktopSocialPlatform;
  label: string;
  url: string;
  badge: string;
}[] = [
  { id: 'whatsapp', label: 'WhatsApp 工作台', url: 'https://web.whatsapp.com', badge: '官方 WhatsApp' },
  { id: 'instagram', label: 'Instagram 私信', url: 'https://www.instagram.com/direct/inbox/', badge: '官方 Instagram' },
  { id: 'linkedin', label: 'LinkedIn 客户', url: 'https://www.linkedin.com/messaging/', badge: '官方 LinkedIn' },
];

const TRANSLATOR_SETTINGS_KEY = 'globalcrm-wa-tr-v4';

const TARGET_LANGS = [
  { code: 'en', label: '英语' },
  { code: 'es', label: '西班牙语' },
  { code: 'pt', label: '葡萄牙语' },
  { code: 'fr', label: '法语' },
  { code: 'de', label: '德语' },
  { code: 'it', label: '意大利语' },
  { code: 'nl', label: '荷兰语' },
  { code: 'ru', label: '俄语' },
  { code: 'ar', label: '阿拉伯语' },
  { code: 'ja', label: '日语' },
  { code: 'ko', label: '韩语' },
  { code: 'vi', label: '越南语' },
  { code: 'th', label: '泰语' },
  { code: 'id', label: '印尼语' },
  { code: 'tr', label: '土耳其语' },
  { code: 'pl', label: '波兰语' },
  { code: 'sv', label: '瑞典语' },
  { code: 'uk', label: '乌克兰语' },
  { code: 'cs', label: '捷克语' },
  { code: 'ro', label: '罗马尼亚语' },
  { code: 'hu', label: '匈牙利语' },
  { code: 'el', label: '希腊语' },
  { code: 'da', label: '丹麦语' },
  { code: 'fi', label: '芬兰语' },
  { code: 'no', label: '挪威语' },
  { code: 'he', label: '希伯来语' },
  { code: 'hi', label: '印地语' },
  { code: 'zh-Hant', label: '繁体中文' },
] as const;

const LANG_LABEL_MAP: Record<string, string> = {
  auto: '自动识别',
  zh: '中文',
  ...Object.fromEntries(TARGET_LANGS.map((l) => [l.code, l.label])),
};

function loadTranslatorSettings(): DesktopTranslatorSettings {
  const defaults: DesktopTranslatorSettings = {
    auto: true,
    scope: 'both',
    live: true,
    intercept: true,
    manualLang: 'auto',
  };
  try {
    const raw = localStorage.getItem(TRANSLATOR_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<DesktopTranslatorSettings>;
    return {
      auto: typeof parsed.auto === 'boolean' ? parsed.auto : defaults.auto,
      scope: parsed.scope === 'incoming' || parsed.scope === 'both' ? parsed.scope : defaults.scope,
      live: typeof parsed.live === 'boolean' ? parsed.live : defaults.live,
      intercept: typeof parsed.intercept === 'boolean' ? parsed.intercept : defaults.intercept,
      manualLang: typeof parsed.manualLang === 'string' ? parsed.manualLang : defaults.manualLang,
    };
  } catch {
    return defaults;
  }
}

const FOCUS_TAGS = [
  '支持小单试销',
  '环保与品质认证',
  '快速打样',
  '定制印字与工艺',
  '稳定交期',
  '价格敏感/阶梯价',
] as const;

const QUICK_RESULTS: { value: FollowUpResult; label: string }[] = [
  { value: 'replied', label: '已回复' },
  { value: 'interested', label: '有意向' },
  { value: 'quoted', label: '已发报价/样品' },
  { value: 'no_reply', label: '待回复' },
];

function inferTargetLangByCountry(country?: string): (typeof TARGET_LANGS)[number]['code'] {
  const code = countryInfo(country)?.code?.toUpperCase();
  if (!code) return 'en';
  if (['DE', 'AT', 'CH'].includes(code)) return 'de';
  if (['FR', 'BE'].includes(code)) return 'fr';
  if (['ES', 'MX', 'CL', 'CO', 'AR', 'PE'].includes(code)) return 'es';
  if (code === 'JP') return 'ja';
  if (code === 'SE') return 'sv';
  if (code === 'IT') return 'it';
  if (['BR', 'PT'].includes(code)) return 'pt';
  if (code === 'NL') return 'nl';
  return 'en';
}

function buildQuickOpener(customer: SocialMatchedDossier | null, platform: DesktopSocialPlatform, projectName?: string): string {
  const firstName = customer?.name?.split(/\s+/)[0] || 'there';
  const company = customer?.company || 'your team';
  const prod = customer?.interestedProducts || 'custom products';
  const brand = projectName || 'our factory';
  if (platform === 'instagram') {
    return `Hi ${firstName}! Love ${company}'s style around ${prod}. We sent a brief catalog & sample idea to your work email — happy to share real product photos here too!`;
  }
  if (platform === 'linkedin') {
    return `Hi ${firstName} — noticed ${company}'s focus on ${prod}. Sent a short note to your inbox; happy to connect here if LinkedIn is easier!`;
  }
  return `Hi ${firstName}, quick note from ${brand} — I sent a brief email with ${prod} options and tiered pricing for ${company}. Just checking if you received it or if I should send photos here?`;
}

export function SocialWorkbenchPage(): React.JSX.Element {
  usePageTitle('社媒工作台');
  const workspace = useWorkspacePage();
  const [searchParams] = useSearchParams();
  const project = useProjectStore((s) => s.activeProject);
  const projectId = project?.id;
  const bridge = getDesktopBridge();
  const isDesktop = Boolean(bridge);

  const initialPlatform = (searchParams.get('platform') as DesktopSocialPlatform | null);
  const [platform, setPlatform] = React.useState<DesktopSocialPlatform>(
    initialPlatform && ['whatsapp', 'instagram', 'linkedin'].includes(initialPlatform) ? initialPlatform : 'whatsapp',
  );
  const [trSettings, setTrSettings] = React.useState<DesktopTranslatorSettings>(() => loadTranslatorSettings());
  const autoTranslate = trSettings.auto;
  const updateTrSettings = React.useCallback((patch: Partial<DesktopTranslatorSettings>) => {
    setTrSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(TRANSLATOR_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Optional storage
      }
      return next;
    });
  }, []);
  const [assistantOpen, setAssistantOpen] = React.useState(true);
  const [viewStatus, setViewStatus] = React.useState<'loading' | 'ready' | 'error'>('loading');

  // Active chat reported by Electron's embedded social view
  const [activeChat, setActiveChat] = React.useState<DesktopActiveChatEvent | null>(null);

  // CRM customer matching & selection
  const [searchText, setSearchText] = React.useState('');
  const [matching, setMatching] = React.useState(false);
  const [matched, setMatched] = React.useState<SocialMatchedDossier | null>(null);
  const [candidates, setCandidates] = React.useState<SocialCandidate[]>([]);
  const [bindingContact, setBindingContact] = React.useState(false);

  // Composer translation & draft injection
  const [cnDraft, setCnDraft] = React.useState('');
  const [targetLang, setTargetLang] = React.useState<(typeof TARGET_LANGS)[number]['code']>('en');
  const [translatedDraft, setTranslatedDraft] = React.useState('');
  const [translating, setTranslating] = React.useState(false);

  // Follow-up sync
  const [followUpResult, setFollowUpResult] = React.useState<FollowUpResult>('interested');
  const [followUpNote, setFollowUpNote] = React.useState('');
  const [pauseAuto, setPauseAuto] = React.useState(true);
  const [selectedTags, setSelectedTags] = React.useState<string[]>([]);
  const [syncingFollowUp, setSyncingFollowUp] = React.useState(false);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const [containerHeight, setContainerHeight] = React.useState<number | null>(null);
  const viewHiddenByOverlayRef = React.useRef(false);
  const mountedOnceRef = React.useRef(false);
  const lastBoundsKeyRef = React.useRef('');
  const headers = React.useMemo(() => (projectId ? { 'x-project-id': projectId } : undefined), [projectId]);
  const isVisible = workspace ? workspace.visible : true;

  // Lock the outer .work-page-scroll container while SocialWorkbenchPage is mounted so:
  // 1) There is ZERO outer scrollbar and zero scroll-feedback drift.
  // 2) Both WhatsApp Web and the right CRM assistant scroll independently at silky 60fps.
  // 3) Top toolbar and WhatsApp bottom composer are ALWAYS 100% inside the visible window.
  React.useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el || !isVisible) return;
    const scrollHost = el.closest('.work-page-scroll') as HTMLElement | null;
    if (!scrollHost) {
      const updateFallback = () => setContainerHeight(Math.max(460, window.innerHeight - 130));
      updateFallback();
      window.addEventListener('resize', updateFallback);
      return () => window.removeEventListener('resize', updateFallback);
    }

    const prevOverflow = scrollHost.style.overflow;
    const prevPadding = scrollHost.style.padding;
    scrollHost.scrollTop = 0;
    scrollHost.style.overflow = 'hidden';
    scrollHost.style.padding = '8px 12px';

    const updateHeight = () => {
      scrollHost.scrollTop = 0;
      const h = Math.max(420, scrollHost.clientHeight - 16);
      setContainerHeight(h);
    };
    updateHeight();

    const ro = new ResizeObserver(updateHeight);
    ro.observe(scrollHost);
    window.addEventListener('resize', updateHeight);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateHeight);
      scrollHost.style.overflow = prevOverflow;
      scrollHost.style.padding = prevPadding;
    };
  }, [isVisible]);

  // Only yield native Chromium view for real blocking modals or open dropdown menus — NEVER hover tooltips!
  const hasBlockingOverlay = React.useCallback((): boolean => {
    return Boolean(
      document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [data-radix-menu-content][data-state="open"]',
      ),
    );
  }, []);

  // Sync Electron WebContentsView bounds with the center viewport slot (deduplicated so zero IPC jitter)
  const pushBounds = React.useCallback(
    async (forceMountPlatform?: DesktopSocialPlatform) => {
      if (!bridge || !isVisible) return;
      const el = viewportRef.current;
      if (!el) return;

      if (hasBlockingOverlay()) {
        if (!viewHiddenByOverlayRef.current) {
          viewHiddenByOverlayRef.current = true;
          lastBoundsKeyRef.current = '';
          await bridge.hideSocialView();
        }
        return;
      }

      const rect = el.getBoundingClientRect();
      const left = Math.max(0, Math.round(rect.left));
      const top = Math.max(0, Math.round(rect.top));
      const right = Math.min(window.innerWidth, Math.round(rect.right));
      const bottom = Math.min(window.innerHeight, Math.round(rect.bottom));
      const width = right - left;
      const height = bottom - top;

      if (width < 80 || height < 80) {
        if (mountedOnceRef.current) {
          mountedOnceRef.current = false;
          lastBoundsKeyRef.current = '';
          await bridge.hideSocialView();
        }
        return;
      }

      const bounds = { x: left, y: top, width, height };
      const targetPlatform = forceMountPlatform ?? platform;
      const key = `${targetPlatform}:${left}:${top}:${width}:${height}`;
      const needMount = Boolean(forceMountPlatform) || viewHiddenByOverlayRef.current || !mountedOnceRef.current;

      if (!needMount && key === lastBoundsKeyRef.current) return;

      viewHiddenByOverlayRef.current = false;
      mountedOnceRef.current = true;
      lastBoundsKeyRef.current = key;

      if (needMount) {
        await bridge.mountSocialView(targetPlatform, bounds);
      } else {
        await bridge.updateSocialBounds(bounds);
      }
    },
    [bridge, isVisible, hasBlockingOverlay, platform],
  );

  React.useEffect(() => {
    if (!bridge) return;
    if (!isVisible) {
      mountedOnceRef.current = false;
      lastBoundsKeyRef.current = '';
      void bridge.hideSocialView();
      return;
    }

    const raf = requestAnimationFrame(() => {
      void pushBounds(platform);
    });

    const el = viewportRef.current;
    const ro = el ? new ResizeObserver(() => void pushBounds()) : null;
    if (el && ro) ro.observe(el);

    const onResize = () => void pushBounds();
    window.addEventListener('resize', onResize);

    // Watch body ONLY for opening/closing modal/menu portals (debounced via rAF)
    let overlayRaf = 0;
    const mo = new MutationObserver(() => {
      if (overlayRaf) return;
      overlayRaf = requestAnimationFrame(() => {
        overlayRaf = 0;
        void pushBounds();
      });
    });
    mo.observe(document.body, { childList: true });

    return () => {
      cancelAnimationFrame(raf);
      if (overlayRaf) cancelAnimationFrame(overlayRaf);
      ro?.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', onResize);
      mountedOnceRef.current = false;
      lastBoundsKeyRef.current = '';
      void bridge.hideSocialView();
    };
  }, [bridge, isVisible, platform, assistantOpen, containerHeight, pushBounds]);

  // Sync v4.0 translator settings to Electron
  React.useEffect(() => {
    if (!bridge) return;
    if (bridge.setTranslatorSettings) {
      void bridge.setTranslatorSettings(trSettings);
    } else {
      void bridge.setAutoTranslate(trSettings.auto);
    }
  }, [bridge, trSettings]);

  // Subscribe to active chat events & translation requests from Electron
  React.useEffect(() => {
    if (!bridge) return;
    const offChat = bridge.onActiveChatChanged((event) => {
      setActiveChat(event);
      if (event.chatLang && TARGET_LANGS.some((l) => l.code === event.chatLang)) {
        setTargetLang(event.chatLang as (typeof TARGET_LANGS)[number]['code']);
      }
    });
    const offStatus = bridge.onViewStatusChanged((status) => {
      if (status.platform === platform) setViewStatus(status.state);
    });
    const offTranslate = bridge.onTranslateRequest((req) => {
      if (!projectId) {
        bridge.sendTranslateResult(req.reqId, null, '未选择项目');
        return;
      }
      void apiPost<{ translated: string; skipped?: boolean }>(
        '/social-workbench/translate',
        {
          text: req.text,
          ...(req.sourceLang ? { sourceLang: req.sourceLang } : {}),
          targetLang: req.targetLang || 'zh',
        },
        { headers: { 'x-project-id': projectId } },
      )
        .then((res) => {
          bridge.sendTranslateResult(req.reqId, res.skipped ? null : res.translated);
        })
        .catch((err) => {
          bridge.sendTranslateResult(req.reqId, null, toErrorMessage(err, '翻译失败'));
        });
    });
    return () => {
      offChat();
      offStatus();
      offTranslate();
    };
  }, [bridge, platform, projectId]);

  // Load initial customer by URL customerId or default candidates
  const loadMatch = React.useCallback(
    async (params: { phone?: string; name?: string; handle?: string; q?: string }) => {
      if (!projectId) return;
      setMatching(true);
      try {
        const qs = new URLSearchParams({ platform });
        if (params.phone) qs.set('phone', params.phone);
        if (params.name) qs.set('name', params.name);
        if (params.handle) qs.set('handle', params.handle);
        if (params.q) qs.set('q', params.q);
        const res = await apiGet<{ matched: SocialMatchedDossier | null; candidates: SocialCandidate[] }>(
          `/social-workbench/match?${qs.toString()}`,
          { headers },
        );
        setMatched(res.matched);
        setCandidates(res.candidates);
      } catch {
        // Silent fallback on background match
      } finally {
        setMatching(false);
      }
    },
    [projectId, platform, headers],
  );

  // Initial load or customerId deep-link
  React.useEffect(() => {
    if (!projectId) return;
    const presetCustomerId = searchParams.get('customerId');
    if (presetCustomerId && /^[a-f\d]{24}$/i.test(presetCustomerId)) {
      setMatching(true);
      void apiGet<SocialMatchedDossier>(`/social-workbench/customers/${presetCustomerId}`, { headers })
        .then((dossier) => {
          setMatched(dossier);
        })
        .catch(() => void loadMatch({}))
        .finally(() => setMatching(false));
    } else {
      void loadMatch({});
    }
  }, [projectId, searchParams, headers, loadMatch]);

  // Auto-match whenever Electron detects a new chat header
  React.useEffect(() => {
    if (!activeChat || (!activeChat.phone && !activeChat.handle && !activeChat.title)) return;
    void loadMatch({
      phone: activeChat.phone || undefined,
      handle: activeChat.handle || undefined,
      name: activeChat.title || undefined,
    });
  }, [activeChat, loadMatch]);

  // Sync tags & inferred target language when matched customer changes
  React.useEffect(() => {
    setSelectedTags(matched?.focusTags ?? []);
    setTargetLang(inferTargetLangByCountry(matched?.country));
  }, [matched]);

  const selectCustomerById = async (id: string) => {
    if (!projectId) return;
    setMatching(true);
    try {
      const dossier = await apiGet<SocialMatchedDossier>(`/social-workbench/customers/${id}`, { headers });
      setMatched(dossier);
    } catch (err) {
      toast.error(toErrorMessage(err, '读取客户资料失败'));
    } finally {
      setMatching(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadMatch({ q: searchText.trim() });
  };

  const handleBindCurrentContact = async () => {
    if (!matched || !activeChat) return;
    const val = activeChat.phone || activeChat.handle || activeChat.title;
    if (!val) {
      toast.info('当前聊天未检测到号码或账号');
      return;
    }
    setBindingContact(true);
    try {
      const updated = await apiPost<SocialMatchedDossier>(
        '/social-workbench/bind-contact',
        { customerId: matched.id, platform, value: val },
        { headers },
      );
      setMatched(updated);
      toast.success(`已将 ${val} 绑定到「${updated.company || updated.name}」`);
    } catch (err) {
      toast.error(toErrorMessage(err, '绑定失败'));
    } finally {
      setBindingContact(false);
    }
  };

  const handleTranslateOutbound = async () => {
    const text = cnDraft.trim();
    if (!text) {
      toast.info('请先输入要发送的中文内容');
      return;
    }
    setTranslating(true);
    try {
      const res = await apiPost<{ translated: string }>(
        '/social-workbench/translate',
        { text, targetLang },
        { headers },
      );
      setTranslatedDraft(res.translated);
    } catch (err) {
      toast.error(toErrorMessage(err, '翻译失败，请检查 AI 模型配置'));
    } finally {
      setTranslating(false);
    }
  };

  const handleInjectText = async (text: string) => {
    if (!text.trim()) return;
    if (bridge) {
      const res = await bridge.injectDraftText(platform, text);
      if (res.ok) {
        toast.success('已填入左侧聊天输入框，请确认后手动按发送');
      } else {
        void navigator.clipboard?.writeText(text).catch(() => {});
        toast.info(res.reason || '请先在左侧点开一个对话窗口；话术已为您复制好');
      }
      return;
    }
    void navigator.clipboard?.writeText(text).then(
      () => toast.success('已复制话术，请粘贴到聊天窗口发送'),
      () => toast.error('复制失败'),
    );
  };

  const handleSyncFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matched) {
      toast.info('请先在上方关联一位客户');
      return;
    }
    const content = followUpNote.trim() || `已通过 ${PLATFORMS.find((p) => p.id === platform)?.label ?? platform} 与客户沟通。`;
    setSyncingFollowUp(true);
    try {
      const res = await apiPost<{ pausedEnrollments: number; customer: SocialMatchedDossier }>(
        '/social-workbench/sync-followup',
        {
          customerId: matched.id,
          platform,
          result: followUpResult,
          content,
          pauseAutoOutreach: pauseAuto,
          focusTags: selectedTags.filter((t) => (FOCUS_TAGS as readonly string[]).includes(t)),
        },
        { headers },
      );
      setMatched(res.customer);
      setFollowUpNote('');
      toast.success(
        res.pausedEnrollments > 0
          ? '跟进记录已入库，并已自动暂停该客户的冷开发信'
          : '跟进记录已同步到 CRM 客户档案',
      );
    } catch (err) {
      toast.error(toErrorMessage(err, '同步跟进失败'));
    } finally {
      setSyncingFollowUp(false);
    }
  };

  const quickOpener = React.useMemo(
    () => buildQuickOpener(matched, platform, project?.name),
    [matched, platform, project?.name],
  );

  const currentPlatformMeta = PLATFORMS.find((p) => p.id === platform) ?? PLATFORMS[0];
  const currentContactValue = activeChat?.phone || activeChat?.handle || '';

  return (
    <div
      ref={containerRef}
      style={containerHeight ? { height: `${containerHeight}px` } : undefined}
      className="flex h-[calc(100vh-8.25rem)] min-h-[460px] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm"
      data-testid="social-workbench-page"
    >
      {/* Top Compact Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/60 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {PLATFORMS.map((item) => {
            const active = platform === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPlatform(item.id)}
                data-testid={`social-tab-${item.id}`}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors',
                  active
                    ? 'border-foreground bg-foreground text-background shadow-sm'
                    : 'border-border bg-card text-foreground/80 hover:border-foreground/35 hover:text-foreground',
                )}
              >
                {item.id === 'whatsapp' ? (
                  <WhatsAppIcon monochrome={active} className="h-3.5 w-3.5" />
                ) : item.id === 'instagram' ? (
                  <InstagramIcon monochrome={active} className="h-3.5 w-3.5" />
                ) : (
                  <LinkedInIcon monochrome={active} className="h-3.5 w-3.5" />
                )}
                <span>{item.label}</span>
              </button>
            );
          })}

          <span className="hidden items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 xl:inline-flex">
            <span className={cn('h-1.5 w-1.5 rounded-full', isDesktop ? 'bg-emerald-500' : 'bg-amber-500')} />
            {isDesktop
              ? `${viewStatus === 'loading' ? '加载中…' : '已连接 · 持久登录'}`
              : '网页模式 · 桌面端可内置窗口'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={autoTranslate}
            onClick={() => updateTrSettings({ auto: !autoTranslate })}
            data-testid="social-auto-translate-toggle"
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
              autoTranslate
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-border bg-card text-muted-foreground hover:text-foreground',
            )}
          >
            <Languages className="h-3.5 w-3.5" aria-hidden />
            <span>翻译助手：{autoTranslate ? '开' : '关'}</span>
          </button>

          {bridge ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => void bridge.reloadSocialView(platform)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              刷新
            </Button>
          ) : (
            <Button asChild variant="outline" size="sm" className="h-8 px-2.5 text-xs">
              <a href={currentPlatformMeta.url} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                新标签打开
              </a>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs"
            onClick={() => setAssistantOpen((v) => !v)}
          >
            {assistantOpen ? <PanelRightClose className="h-3.5 w-3.5" aria-hidden /> : <PanelRightOpen className="h-3.5 w-3.5" aria-hidden />}
            <span className="hidden sm:inline">{assistantOpen ? '收起助手' : '展开助手'}</span>
          </Button>
        </div>
      </div>

      {/* Main Split Body: Center Embedded Chromium Slot + Right CRM Sales Assistant */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Center Native Chromium Slot */}
        <div
          ref={viewportRef}
          data-testid="social-viewport-slot"
          className="relative flex min-w-0 flex-1 flex-col items-center justify-center bg-surface/35"
        >
          {isDesktop ? (
            <div className="flex flex-col items-center gap-2.5 text-center text-xs text-muted-foreground">
              {viewStatus === 'ready' ? (
                <>
                  <p>{currentPlatformMeta.label} 会话已在后台保持登录</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => void pushBounds(platform)}>
                    立即显示窗口
                  </Button>
                </>
              ) : (
                <>
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground/70" aria-hidden />
                  <p>正在连接 {currentPlatformMeta.label}（本地独立隔离会话）…</p>
                  <p className="text-[11px] opacity-80">首次使用请使用手机扫码登录，登录态将自动安全保存在本机</p>
                </>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                <MonitorSmartphone className="h-6 w-6" aria-hidden />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-foreground">在 Windows 桌面端内直接使用{currentPlatformMeta.badge}</h2>
                <p className="text-xs leading-5 text-muted-foreground">
                  普通浏览器出于安全策略禁止网页嵌入 WhatsApp / Instagram / LinkedIn。使用 GlobalCRM Windows 桌面端打开本页，即可在此区域直接扫码登录官方社媒，并自动开启聊天气泡实时中文翻译。
                </p>
              </div>
              <div className="rounded-lg border border-border/80 bg-surface/60 p-3 text-left text-xs leading-5 text-muted-foreground">
                <p className="font-semibold text-foreground">快速启动桌面端：</p>
                <p className="mt-1">运行项目根目录下的 <code className="rounded bg-card px-1.5 py-0.5 text-[11px] text-foreground">desktop\start-globalcrm-desktop.bat</code>，登录后点击左侧「社媒工作台」即可生效。</p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <Button asChild size="sm">
                  <a href={currentPlatformMeta.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    先在新标签页打开 {currentPlatformMeta.badge}
                  </a>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link to={ROUTES.dashboard}>
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                    返回今日工作
                  </Link>
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Right CRM Sales Assistant Panel */}
        {assistantOpen ? (
          <aside
            className="flex w-[340px] shrink-0 flex-col overflow-y-auto border-l border-border bg-card xl:w-[368px]"
            data-testid="social-sales-assistant"
          >
            {/* Assistant Header + Search */}
            <div className="space-y-2 border-b border-border/80 bg-surface/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden />
                  <h2 className="text-xs font-semibold text-foreground">CRM 销售助手</h2>
                </div>
                {activeChat && (activeChat.title || activeChat.phone || activeChat.handle) ? (
                  <span className="max-w-[190px] truncate rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300">
                    当前会话：{activeChat.title || activeChat.phone || activeChat.handle}
                  </span>
                ) : (
                  <span className="text-[11px] text-muted-foreground">{project?.name || '当前项目'}</span>
                )}
              </div>

              <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  <Input
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="搜客户姓名、公司或手机号关联…"
                    className="h-8 bg-card pl-7 text-xs"
                  />
                </div>
                <Button type="submit" variant="outline" size="sm" className="h-8 px-2.5 text-xs" loading={matching}>
                  搜客户
                </Button>
              </form>

              {candidates.length > 0 ? (
                <div className="flex gap-1 overflow-x-auto pb-0.5">
                  {candidates.slice(0, 6).map((c) => {
                    const isCurrent = matched?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => void selectCustomerById(c.id)}
                        className={cn(
                          'shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                          isCurrent
                            ? 'border-foreground bg-foreground text-background'
                            : 'border-border bg-card text-foreground/80 hover:border-foreground/40',
                        )}
                      >
                        {c.company || c.name}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="flex-1 space-y-3 p-3">
              {/* Matched Customer Summary Card */}
              {matched ? (
                <div className="space-y-2 rounded-xl border border-border bg-surface/35 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={customerDetailPath(matched.id)}
                        className="flex items-center gap-1 truncate text-sm font-semibold text-foreground hover:underline"
                      >
                        <span className="truncate">{matched.company || matched.name}</span>
                        <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                      </Link>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {matched.name}
                        {matched.country ? ` · ${countryInfo(matched.country)?.name || matched.country}` : ''}
                        {matched.grade ? ` · ${matched.grade} 级` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full border border-border bg-card px-2 py-0.5 text-[10.5px] font-medium text-foreground">
                      {CUSTOMER_STATUS_LABEL[matched.status as CustomerStatus] ?? matched.status}
                    </span>
                  </div>

                  {/* Bind current detected phone/handle if not saved yet */}
                  {currentContactValue &&
                  !matched.whatsapp.includes(currentContactValue) &&
                  !matched.instagram.includes(currentContactValue) &&
                  !matched.linkedin.includes(currentContactValue) ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      loading={bindingContact}
                      onClick={() => void handleBindCurrentContact()}
                      className="h-7 w-full justify-center text-[11px]"
                    >
                      <Link2 className="h-3 w-3" aria-hidden />
                      把「{currentContactValue}」绑定到此客户
                    </Button>
                  ) : null}

                  {/* Auto-Outreach 3-Step Status */}
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-card px-2.5 py-1.5 text-[11px]">
                    <span className="text-muted-foreground">
                      {matched.autoProgress.paused ? '自动开发已暂停' : '自动开发进度'}
                    </span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3].map((step) => (
                        <span
                          key={step}
                          className={cn(
                            'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                            matched.autoProgress.paused
                              ? 'bg-muted text-muted-foreground'
                              : step <= matched.autoProgress.currentStep
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-border/60 text-muted-foreground',
                          )}
                        >
                          第{step}封
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Specs & Quotations */}
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <div className="rounded-lg border border-border/70 bg-card px-2 py-1.5">
                      <span className="block text-[10px] text-muted-foreground">意向产品</span>
                      <span className="block truncate font-medium text-foreground">{matched.interestedProducts || '未登记'}</span>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-card px-2 py-1.5">
                      <span className="block text-[10px] text-muted-foreground">关联报价</span>
                      {matched.quotations.length > 0 ? (
                        <Link
                          to={`${ROUTES.quotations}?customerId=${matched.id}`}
                          className="flex items-center gap-1 truncate font-semibold text-amber-700 hover:underline dark:text-amber-300"
                        >
                          <ReceiptText className="h-3 w-3 shrink-0" aria-hidden />
                          <span className="truncate">{matched.quotations[0].quotationNo}</span>
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">暂无报价</span>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-border bg-surface/35 p-3 text-center text-xs text-muted-foreground">
                  <UserCheck className="mx-auto mb-1 h-4 w-4 opacity-70" aria-hidden />
                  <p>未自动匹配到档案，可在上方搜索客户并一键关联。</p>
                </div>
              )}

              {/* WhatsApp Translator v4.0 Controls (Synced Live With Embedded WhatsApp) */}
              <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-3" data-testid="social-translator-v4-panel">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    <Languages className="h-3.5 w-3.5" aria-hidden />
                    <span>翻译助手 v4.0</span>
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-800 dark:text-emerald-300">
                    {activeChat?.chatLang
                      ? `${LANG_LABEL_MAP[activeChat.chatLang] || activeChat.chatLang}${activeChat.chatLangSource === 'manual' ? '（手动）' : activeChat.chatLangSource === 'detected' ? '（自动识别）' : '（默认）'}`
                      : '自动识别语言'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="客户语言"
                    value={trSettings.manualLang}
                    onChange={(e) => updateTrSettings({ manualLang: e.target.value })}
                    className="h-7 rounded-md border border-border bg-card px-2 text-[11px] font-medium text-foreground"
                  >
                    <option value="auto">客户语言：自动识别</option>
                    <option value="zh">中文客户（不翻译）</option>
                    {TARGET_LANGS.map((l) => (
                      <option key={l.code} value={l.code}>
                        手动：{l.label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="翻译范围"
                    value={trSettings.scope}
                    onChange={(e) => updateTrSettings({ scope: e.target.value === 'incoming' ? 'incoming' : 'both' })}
                    className="h-7 rounded-md border border-border bg-card px-2 text-[11px] font-medium text-foreground"
                  >
                    <option value="both">收发消息都翻译</option>
                    <option value="incoming">仅翻译客户消息</option>
                  </select>
                </div>

                <div className="space-y-1 text-[11px] text-foreground/90">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={trSettings.auto}
                      onChange={(e) => updateTrSettings({ auto: e.target.checked })}
                      className="h-3.5 w-3.5 rounded border-border accent-emerald-600"
                    />
                    <span>收到外语消息自动识别语言并译成中文</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={trSettings.live}
                      onChange={(e) => updateTrSettings({ live: e.target.checked })}
                      className="h-3.5 w-3.5 rounded border-border accent-emerald-600"
                    />
                    <span>在 WhatsApp 输入框打中文，实时出译文预览条</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={trSettings.intercept}
                      onChange={(e) => updateTrSettings({ intercept: e.target.checked })}
                      className="h-3.5 w-3.5 rounded border-border accent-emerald-600"
                    />
                    <span>按回车前自动把中文替换为外语（再按回车发送）</span>
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10.5px] text-muted-foreground">快捷键 Alt+Enter 立即替换</span>
                  {bridge?.scanTranslations ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void bridge.scanTranslations?.(platform);
                        toast.success('已触发翻译当前可见消息');
                      }}
                      className="h-6 border-emerald-500/40 bg-card px-2 text-[11px] text-emerald-800 hover:bg-emerald-500/10 dark:text-emerald-300"
                    >
                      立即翻译当前消息
                    </Button>
                  ) : null}
                </div>
              </div>

              {/* Bilingual Outbound Translator + Direct Fill */}
              <div className="space-y-2 rounded-xl border border-border bg-surface/35 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 text-xs font-semibold text-foreground">
                    <Languages className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden />
                    中文写消息 → 译成外语填入
                  </span>
                  <select
                    aria-label="目标语言"
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value as (typeof TARGET_LANGS)[number]['code'])}
                    className="h-6 rounded border border-border bg-card px-1.5 text-[11px] font-medium text-foreground"
                  >
                    {TARGET_LANGS.map((l) => (
                      <option key={l.code} value={l.code}>{l.label}</option>
                    ))}
                  </select>
                </div>

                <Textarea
                  rows={2}
                  value={cnDraft}
                  onChange={(e) => setCnDraft(e.target.value)}
                  placeholder="输入中文（如：我们支持 500 个小单试销，5 天可以出定制样）"
                  className="min-h-14 resize-none bg-card text-xs"
                />

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={translating}
                    onClick={() => void handleTranslateOutbound()}
                    className="h-7 flex-1 text-xs"
                  >
                    翻译成{TARGET_LANGS.find((l) => l.code === targetLang)?.label}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!translatedDraft.trim()}
                    onClick={() => void handleInjectText(translatedDraft)}
                    className="h-7 bg-emerald-600 px-2.5 text-xs text-white hover:bg-emerald-700"
                  >
                    <Send className="h-3 w-3" aria-hidden />
                    填入聊天框
                  </Button>
                </div>

                {translatedDraft ? (
                  <div className="rounded-lg border border-emerald-500/30 bg-card p-2 text-xs leading-5 text-foreground">
                    {translatedDraft}
                  </div>
                ) : null}

                {/* 1-Click Preset Opener */}
                <div className="border-t border-border/60 pt-2">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-muted-foreground">快捷跟进开场白</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleInjectText(quickOpener)}
                        className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
                      >
                        一键填入
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(quickOpener);
                          toast.success('已复制开场白');
                        }}
                        className="rounded border border-border bg-card px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:text-foreground"
                      >
                        <Copy className="inline h-2.5 w-2.5" aria-hidden />
                      </button>
                    </div>
                  </div>
                  <p className="rounded-md border border-border/70 bg-card p-2 text-[11px] leading-4 text-muted-foreground">
                    {quickOpener}
                  </p>
                </div>
              </div>

              {/* 1-Click Sync Follow-up back to CRM */}
              <form onSubmit={(e) => void handleSyncFollowUp(e)} className="space-y-2 rounded-xl border border-border bg-surface/35 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 text-xs font-semibold text-foreground">
                    <NotebookPen className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                    聊完同步跟进记录
                  </span>
                </div>

                <div className="flex flex-wrap gap-1">
                  {QUICK_RESULTS.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setFollowUpResult(item.value)}
                      className={cn(
                        'rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
                        followUpResult === item.value
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Buying Focus Chips */}
                <div className="flex flex-wrap gap-1">
                  {FOCUS_TAGS.map((tag) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setSelectedTags((prev) =>
                            prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
                          )
                        }
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[10.5px] transition-colors',
                          active
                            ? 'border-emerald-600 bg-emerald-600/15 font-semibold text-emerald-800 dark:text-emerald-300'
                            : 'border-border bg-card text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {active ? '✓ ' : '+ '}
                        {tag}
                      </button>
                    );
                  })}
                </div>

                <Textarea
                  rows={2}
                  value={followUpNote}
                  onChange={(e) => setFollowUpNote(e.target.value)}
                  placeholder="记录沟通要点（例如：客户需要 2000 个报价，要求看环保认证）"
                  className="min-h-14 resize-none bg-card text-xs"
                />

                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-foreground/90">
                  <input
                    type="checkbox"
                    checked={pauseAuto}
                    onChange={(e) => setPauseAuto(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-border accent-foreground"
                  />
                  <PauseCircle className="h-3 w-3 text-rose-500" aria-hidden />
                  <span>同步暂停该客户的冷开发信（防撞车）</span>
                </label>

                <Button
                  type="submit"
                  size="sm"
                  disabled={!matched}
                  loading={syncingFollowUp}
                  className="h-8 w-full text-xs"
                  data-testid="social-sync-followup-btn"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden />
                  保存到 CRM 跟进记录
                </Button>

                {matched && matched.recentFollowUps.length > 0 ? (
                  <ul className="space-y-1.5 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                    {matched.recentFollowUps.slice(0, 3).map((f) => (
                      <li key={f.id} className="leading-4">
                        <span className="font-medium text-foreground/85">
                          {formatShortDateTime(f.followUpAt)} · {FOLLOW_UP_METHOD_LABEL[f.method as keyof typeof FOLLOW_UP_METHOD_LABEL] ?? f.method}（{FOLLOW_UP_RESULT_LABEL[f.result as keyof typeof FOLLOW_UP_RESULT_LABEL] ?? f.result}）
                        </span>
                        <p className="mt-0.5 line-clamp-2">{f.content}</p>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </form>
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
