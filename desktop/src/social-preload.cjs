'use strict';
const { ipcRenderer } = require('electron');

/**
 * Isolated preload injected into official WhatsApp Web / Instagram / LinkedIn views.
 * Security boundaries:
 * - Zero access to Node.js APIs, filesystem, or GlobalCRM credentials.
 * - Read-only observation of active chat header & visible message bubbles for translation.
 * - Composer insertion ONLY fills the text input; human MUST press Enter / Send manually.
 */
const host = (window.location.hostname || '').toLowerCase();
const platform = host.includes('whatsapp')
  ? 'whatsapp'
  : host.includes('instagram')
    ? 'instagram'
    : host.includes('linkedin')
      ? 'linkedin'
      : 'whatsapp';

let autoTranslateEnabled = true;
let lastChatKey = '';
let activeTranslations = 0;
const MAX_CONCURRENT_TRANSLATIONS = 3;
const translateQueue = [];

function injectStyles() {
  if (document.getElementById('gcrm-social-style')) return;
  const style = document.createElement('style');
  style.id = 'gcrm-social-style';
  style.textContent = `
    .gcrm-inline-tr {
      margin-top: 4px;
      padding-top: 3px;
      border-top: 1px dashed rgba(100, 116, 139, 0.32);
      font-size: 12px;
      line-height: 1.45;
      color: #0369a1;
      white-space: pre-wrap;
      word-break: break-word;
      user-select: text;
    }
    body.dark .gcrm-inline-tr,
    html.dark .gcrm-inline-tr,
    [data-theme="dark"] .gcrm-inline-tr {
      color: #7dd3fc;
    }
    body.gcrm-tr-hidden .gcrm-inline-tr {
      display: none !important;
    }
  `;
  (document.head || document.documentElement).appendChild(style);
}

function isPredominantlyChineseOrTrivial(text) {
  const cleaned = text.replace(/[\s\d\p{P}\p{S}]/gu, '');
  if (!cleaned || cleaned.length < 2) return true;
  const zh = (cleaned.match(/[\u4e00-\u9fff]/g) || []).length;
  return zh / cleaned.length >= 0.7;
}

function extractPhoneCandidate(text) {
  if (!text) return '';
  const match = text.match(/\+?\d[\d\s\-()]{6,20}\d/);
  return match ? match[0].trim() : '';
}

function detectActiveChat() {
  let title = '';
  let phone = '';
  let handle = '';

  if (platform === 'whatsapp') {
    const header = document.querySelector('#main header');
    if (header) {
      const titleEl =
        header.querySelector('span[dir="auto"][title]') ||
        header.querySelector('div[role="button"] span[dir="auto"]') ||
        header.querySelector('span[dir="auto"]');
      title = (titleEl?.getAttribute('title') || titleEl?.textContent || '').trim();
      const fullHeaderText = (header.textContent || '').trim();
      phone = extractPhoneCandidate(title) || extractPhoneCandidate(fullHeaderText);
    }
  } else if (platform === 'instagram') {
    const headerLink = document.querySelector('main header a[href^="/"], section header a[href^="/"]');
    const href = headerLink?.getAttribute('href') || '';
    const seg = href.split('/').filter(Boolean)[0] || '';
    if (seg && !['direct', 'inbox', 'explore', 'reels'].includes(seg)) {
      handle = `@${seg}`;
    }
    const heading =
      document.querySelector('main header h2, main header span[dir="auto"], section header span[dir="auto"]');
    title = (heading?.textContent || '').trim();
  } else if (platform === 'linkedin') {
    const msgHeader =
      document.querySelector('.msg-entity-lockup__entity-title') ||
      document.querySelector('.msg-thread h2') ||
      document.querySelector('main h1');
    title = (msgHeader?.textContent || '').trim();
    const pathMatch = window.location.pathname.match(/^\/in\/([^/]+)/i);
    if (pathMatch) handle = pathMatch[1];
  }

  const key = `${platform}|${title}|${phone}|${handle}`;
  if (key !== lastChatKey && (title || phone || handle)) {
    lastChatKey = key;
    ipcRenderer.send('social:chat-changed', { platform, title, phone, handle });
  }
}

function drainTranslateQueue() {
  while (autoTranslateEnabled && activeTranslations < MAX_CONCURRENT_TRANSLATIONS && translateQueue.length > 0) {
    const job = translateQueue.shift();
    if (!job || !job.el.isConnected) continue;
    activeTranslations += 1;
    ipcRenderer
      .invoke('social:translate-req', {
        platform,
        text: job.text,
        targetLang: 'zh',
      })
      .then((res) => {
        if (!job.el.isConnected) return;
        const translated = res && typeof res.translated === 'string' ? res.translated.trim() : '';
        if (translated && translated !== job.text) {
          let trEl = job.el.parentElement?.querySelector('.gcrm-inline-tr');
          if (!trEl) {
            trEl = document.createElement('div');
            trEl.className = 'gcrm-inline-tr';
            job.el.insertAdjacentElement('afterend', trEl);
          }
          trEl.textContent = `中文：${translated}`;
        }
        job.el.dataset.gcrmTr = 'done';
      })
      .catch(() => {
        if (job.el.isConnected) job.el.dataset.gcrmTr = 'failed';
      })
      .finally(() => {
        activeTranslations = Math.max(0, activeTranslations - 1);
        drainTranslateQueue();
      });
  }
}

function scanWhatsAppBubbles() {
  if (platform !== 'whatsapp' || !autoTranslateEnabled) return;
  const main = document.querySelector('#main');
  if (!main) return;
  const nodes = main.querySelectorAll('span.selectable-text.copyable-text, div.copyable-text span._ao3e');
  const recent = Array.from(nodes).slice(-24);
  for (const el of recent) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.dataset.gcrmTr) continue;
    if (el.closest('footer') || el.closest('header')) continue;
    const text = (el.innerText || el.textContent || '').trim();
    if (!text || text.length > 1200 || isPredominantlyChineseOrTrivial(text)) {
      el.dataset.gcrmTr = 'skip';
      continue;
    }
    el.dataset.gcrmTr = 'pending';
    translateQueue.push({ el, text });
  }
  drainTranslateQueue();
}

function insertTextIntoComposer(text) {
  let target = null;
  if (platform === 'whatsapp') {
    target =
      document.querySelector('#main footer div[contenteditable="true"][role="textbox"]') ||
      document.querySelector('#main footer div[contenteditable="true"]');
  } else if (platform === 'instagram') {
    target = document.querySelector('div[role="textbox"][contenteditable="true"], textarea[placeholder]');
  } else if (platform === 'linkedin') {
    target = document.querySelector('.msg-form__contenteditable[contenteditable="true"], div[role="textbox"][contenteditable="true"]');
  }

  if (!target) {
    return { ok: false, reason: '未找到聊天输入框，请先在左侧点开一个对话窗口' };
  }

  target.focus();
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    target.setRangeText(text, start, end, 'end');
    target.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true };
  }

  // ContentEditable composer (WhatsApp Web / Instagram / LinkedIn) — inserts text cleanly without sending!
  try {
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(target);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    const inserted = document.execCommand('insertText', false, text);
    if (!inserted) {
      target.textContent = (target.textContent ? `${target.textContent} ` : '') + text;
      target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: '填入失败，已为您复制话术，可直接 Ctrl+V 粘贴' };
  }
}

ipcRenderer.on('social:set-translate', (_event, payload) => {
  autoTranslateEnabled = Boolean(payload && payload.enabled);
  if (document.body) {
    document.body.classList.toggle('gcrm-tr-hidden', !autoTranslateEnabled);
  }
  if (autoTranslateEnabled) {
    scanWhatsAppBubbles();
  }
});

ipcRenderer.on('social:inject-text-req', (_event, payload) => {
  const result = insertTextIntoComposer(String(payload?.text ?? ''));
  ipcRenderer.send('social:inject-text-res', { reqId: payload?.reqId, result });
});

let scanTimer = null;
function scheduleScan() {
  clearTimeout(scanTimer);
  scanTimer = setTimeout(() => {
    injectStyles();
    detectActiveChat();
    scanWhatsAppBubbles();
  }, 420);
}

window.addEventListener('DOMContentLoaded', () => {
  injectStyles();
  const observer = new MutationObserver(() => scheduleScan());
  observer.observe(document.documentElement, { childList: true, subtree: true });
  scheduleScan();
});
