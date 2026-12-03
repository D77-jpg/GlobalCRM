export type DesktopSocialPlatform = 'whatsapp' | 'instagram' | 'linkedin';

export interface DesktopViewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DesktopTranslatorSettings {
  auto: boolean;
  scope: 'both' | 'incoming';
  live: boolean;
  intercept: boolean;
  /** 'auto' for automatic per-chat detection, or explicit language code (e.g. 'en', 'es', 'zh'). */
  manualLang: string;
}

export interface DesktopActiveChatEvent {
  platform: DesktopSocialPlatform;
  title: string;
  phone: string;
  handle: string;
  lastInboundText?: string;
  chatLang?: string;
  chatLangSource?: 'manual' | 'detected' | 'default';
}

export interface DesktopTranslateRequest {
  reqId: string;
  platform: DesktopSocialPlatform;
  text: string;
  sourceLang?: string;
  targetLang: string;
}

export interface GlobalCrmDesktopBridge {
  readonly isDesktop: true;
  readonly version: string;
  readonly platformOs: string;
  mountSocialView: (platform: DesktopSocialPlatform, bounds: DesktopViewBounds) => Promise<void>;
  updateSocialBounds: (bounds: DesktopViewBounds) => Promise<void>;
  hideSocialView: () => Promise<void>;
  reloadSocialView: (platform: DesktopSocialPlatform) => Promise<void>;
  openSocialExternal: (platform: DesktopSocialPlatform) => Promise<void>;
  setAutoTranslate: (enabled: boolean) => Promise<void>;
  setTranslatorSettings?: (settings: Partial<DesktopTranslatorSettings>) => Promise<void>;
  scanTranslations?: (platform: DesktopSocialPlatform) => Promise<void>;
  injectDraftText: (platform: DesktopSocialPlatform, text: string) => Promise<{ ok: boolean; reason?: string }>;
  sendTranslateResult: (reqId: string, translated: string | null, error?: string) => void;
  onActiveChatChanged: (cb: (event: DesktopActiveChatEvent) => void) => () => void;
  onTranslateRequest: (cb: (req: DesktopTranslateRequest) => void) => () => void;
  onViewStatusChanged: (cb: (status: { platform: DesktopSocialPlatform; state: 'loading' | 'ready' | 'error'; detail?: string }) => void) => () => void;
}

declare global {
  interface Window {
    globalCrmDesktop?: GlobalCrmDesktopBridge;
  }
}

export function getDesktopBridge(): GlobalCrmDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.globalCrmDesktop;
  return bridge && bridge.isDesktop === true ? bridge : null;
}

export function isDesktopApp(): boolean {
  return Boolean(getDesktopBridge());
}
