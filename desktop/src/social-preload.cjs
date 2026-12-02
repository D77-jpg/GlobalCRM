'use strict';
const { ipcRenderer } = require('electron');

/**
 * GlobalCRM Desktop Social Preload · v4.0 Upgraded Translator Engine
 * -------------------------------------------------------------------
 * Brings WA-Local-Translator v4.0 UX natively into GlobalCRM Desktop:
 * - 39-language auto-detection + per-chat weighted language learning
 * - Rich emerald bubble translations (receiving + outgoing or incoming-only)
 * - Direct WhatsApp input box live Chinese -> buyer language floating preview bar
 * - Smart Enter / Send interception (translates Chinese in-place before sending; human presses Enter again to send)
 * - Alt+Enter instant translate-and-replace shortcut + 1-click Undo
 * - Zero auto-sending, zero Node.js exposure, zero CRM credential access
 */
const host = (window.location.hostname || '').toLowerCase();
const platform = host.includes('whatsapp')
  ? 'whatsapp'
  : host.includes('instagram')
    ? 'instagram'
    : host.includes('linkedin')
      ? 'linkedin'
      : 'whatsapp';

const settings = {
  auto: true,
  scope: 'both',
  live: true,
  intercept: true,
  manualLang: 'auto',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const countRe = (t, re) => (t.match(re) || []).length;

/* ============================== 39-Language Detection ============================== */
let dn = null;
try {
  dn = new Intl.DisplayNames(['zh-CN'], { type: 'language' });
} catch {}
function lname(c) {
  if (!c || c === 'auto') return '自动识别';
  if (c === 'zh') return '中文';
  if (c === 'zh-Hant') return '繁体中文';
  try {
    return (dn && dn.of(c)) || c;
  } catch {
    return c;
  }
}
const isZh = (l) => l === 'zh' || l === 'zh-Hant';

function scriptStats(t) {
  return {
    han: countRe(t, /\p{Script=Han}/gu),
    kana: countRe(t, /[\p{Script=Hiragana}\p{Script=Katakana}]/gu),
    hangul: countRe(t, /\p{Script=Hangul}/gu),
    thai: countRe(t, /\p{Script=Thai}/gu),
    arabic: countRe(t, /\p{Script=Arabic}/gu),
    cyrillic: countRe(t, /\p{Script=Cyrillic}/gu),
    devanagari: countRe(t, /\p{Script=Devanagari}/gu),
    hebrew: countRe(t, /\p{Script=Hebrew}/gu),
    greek: countRe(t, /\p{Script=Greek}/gu),
    bengali: countRe(t, /\p{Script=Bengali}/gu),
    tamil: countRe(t, /\p{Script=Tamil}/gu),
    telugu: countRe(t, /\p{Script=Telugu}/gu),
    kannada: countRe(t, /\p{Script=Kannada}/gu),
  };
}

function fixedScript(s, total) {
  const big = (n) => n / total >= 0.5;
  if (s.kana > 0 && big(s.kana + s.han)) return { lang: 'ja', conf: 0.95 };
  if (big(s.han)) return { lang: 'zh', conf: 0.95 };
  if (big(s.hangul)) return { lang: 'ko', conf: 0.95 };
  if (big(s.thai)) return { lang: 'th', conf: 0.95 };
  if (big(s.hebrew)) return { lang: 'he', conf: 0.95 };
  if (big(s.greek)) return { lang: 'el', conf: 0.95 };
  if (big(s.devanagari)) return { lang: 'hi', conf: 0.9 };
  if (big(s.bengali)) return { lang: 'bn', conf: 0.95 };
  if (big(s.tamil)) return { lang: 'ta', conf: 0.95 };
  if (big(s.telugu)) return { lang: 'te', conf: 0.95 };
  if (big(s.kannada)) return { lang: 'kn', conf: 0.95 };
  return null;
}

const STOP = {
  en: 'the and is are you for with this that have not your what please can will would how much price order hello thanks',
  es: 'el la los las de que y en un una por con para es no se su mi gracias hola precio pedido cuanto cuánto quiero favor buenos buenas',
  pt: 'o a os as de que e em um uma por com para é não se seu meu obrigado obrigada olá preço pedido quanto quero favor bom você voce',
  fr: 'le la les des et est un une pour avec pas vous nous je merci bonjour prix commande combien veuillez très',
  de: 'der die das und ist nicht ein eine für mit ich sie wir danke hallo preis bestellung wie viel bitte',
  it: 'il lo gli di che e un una per con non è mi grazie ciao prezzo ordine quanto vorrei buongiorno',
  nl: 'de het een en is niet voor met ik je wij dank hallo prijs bestelling hoeveel graag',
  sv: 'och att det som en på är av för med till den har vi ni tack hej pris',
  id: 'yang dan di ini itu untuk dengan tidak saya anda terima kasih halo harga pesanan berapa mohon',
  tr: 've bir bu için ile değil ben siz teşekkür merhaba fiyat sipariş kaç lütfen',
  pl: 'i w nie to jest na się że dla z dziękuję cześć cena zamówienie ile proszę',
  vi: 'và là của có không tôi bạn cảm ơn xin chào giá đơn hàng bao nhiêu vui lòng',
};
const STOPSET = Object.fromEntries(Object.entries(STOP).map(([k, v]) => [k, new Set(v.split(' '))]));

function heuristicDetect(t, s, total) {
  if (s.arabic / total >= 0.5) return { lang: 'ar', conf: 0.75 };
  if (s.cyrillic / total >= 0.5) return { lang: 'ru', conf: 0.75 };
  const words = t.toLowerCase().split(/\s+/).filter(Boolean);
  const score = {};
  for (const [l, set] of Object.entries(STOPSET)) {
    score[l] = words.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0);
  }
  if (/[ñ¿¡]/i.test(t)) score.es += 3;
  if (/[ãõ]/i.test(t)) score.pt += 3;
  if (/ß/.test(t)) score.de += 3;
  if (/[ğşı]/i.test(t)) score.tr += 3;
  if (/[ąęłśźż]/i.test(t)) score.pl += 3;
  if (/[ơưăđ]/i.test(t)) score.vi += 3;
  if (/[åäö]/i.test(t)) score.sv += 2;
  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  const [l1, s1] = ranked[0];
  const s2 = ranked[1][1];
  if (s1 >= 2 && s1 > s2) return { lang: l1, conf: Math.min(0.9, 0.55 + 0.1 * (s1 - s2)) };
  if (s1 === 0 && /^[\x00-\x7f]*$/.test(t)) return { lang: 'en', conf: 0.35 };
  return { lang: s1 > s2 ? l1 : null, conf: 0.3 };
}

function detectLang(text) {
  const clean = text.replace(/https?:\/\/\S+/g, ' ').replace(/[\d\s\p{P}\p{S}]+/gu, ' ').trim();
  const letters = countRe(clean, /\p{L}/gu);
  if (!letters) return { lang: null, conf: 0, letters: 0 };
  const st = scriptStats(clean);
  const fixed = fixedScript(st, letters);
  if (fixed) return { ...fixed, letters };
  return { ...heuristicDetect(clean, st, letters), letters };
}
const isSure = (r) => Boolean(r.lang && r.letters >= 3 && (r.conf >= 0.75 || (r.conf >= 0.5 && r.letters >= 20)));

/* ============================== Per-Chat Language Memory ============================== */
const chats = new Map();
let currentChat = '';
let lastReportedChatKey = '';

function chatState(key = currentChat) {
  let c = chats.get(key);
  if (!c) {
    c = { scores: {}, manual: null };
    chats.set(key, c);
  }
  return c;
}

function learnLang(l) {
  if (!currentChat || !l) return;
  const c = chatState(currentChat);
  for (const k in c.scores) c.scores[k] *= 0.85;
  c.scores[l] = (c.scores[l] || 0) + 1;
}

function dominantLang(key = currentChat) {
  const c = chats.get(key);
  if (!c) return null;
  let best = null;
  let bs = 0;
  for (const [l, s] of Object.entries(c.scores)) {
    if (s > bs) {
      best = l;
      bs = s;
    }
  }
  return bs >= 0.8 ? best : null;
}

function effectiveLang() {
  const c = chats.get(currentChat);
  if (c && c.manual && c.manual !== 'auto') return { lang: c.manual, source: 'manual' };
  if (settings.manualLang && settings.manualLang !== 'auto') return { lang: settings.manualLang, source: 'manual' };
  const dom = dominantLang(currentChat);
  if (dom) return { lang: dom, source: 'detected' };
  return { lang: 'en', source: 'default' };
}

/* ============================== Styles & Floating Preview Bar ============================== */
let pvHost = null;
let pvShadow = null;
let pvState = { mode: '', original: '', out: '', lang: '' };
let previewSeq = 0;
let composeBusy = false;
let suppressUntil = 0;
let pvTimer = null;

function ensureStylesAndPreviewBar() {
  if (!document.getElementById('gcrm-social-style')) {
    const style = document.createElement('style');
    style.id = 'gcrm-social-style';
    style.textContent = `
      [data-wa-local-result] {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font: 13px/1.55 "Segoe UI", "Microsoft YaHei", sans-serif;
        color: #08775b;
        background: #eef9f2;
        padding: 6px 10px;
        margin: 6px 0 2px 0;
        border-left: 3px solid #159570;
        border-radius: 6px;
        user-select: text;
      }
      body.dark [data-wa-local-result],
      html.dark [data-wa-local-result],
      [data-theme="dark"] [data-wa-local-result] {
        color: #a7f3d0;
        background: rgba(16, 185, 129, 0.14);
        border-left-color: #34d399;
      }
      [data-wa-local-result][data-wa-local-error] {
        color: #b45309;
        background: #fffbeb;
        border-left-color: #f59e0b;
      }
      body.gcrm-tr-hidden [data-wa-local-result] {
        display: none !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  if (platform === 'whatsapp' && !pvHost && document.documentElement) {
    pvHost = document.createElement('div');
    pvHost.id = 'gcrm-wa-translator-v4-preview';
    pvHost.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483646';
    pvShadow = pvHost.attachShadow({ mode: 'closed' });
    pvShadow.innerHTML = `<style>
      *{box-sizing:border-box}
      .bar{position:fixed;background:#fff;border:1px solid #159570;border-left:4px solid #159570;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.18);padding:8px 11px;font:13.5px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;color:#172b27;max-height:32vh;overflow:auto}
      .bar[hidden]{display:none}
      .head{display:flex;align-items:center;gap:8px;font-size:12px;color:#087d63;margin-bottom:4px}
      .sp{flex:1}
      .head button{font:inherit;font-size:12px;cursor:pointer;border:1px solid #ccd9d3;border-radius:6px;padding:2px 9px;background:#f5f8f6;color:#172b27}
      .head .go{background:#087d63;color:#fff;border-color:#087d63;font-weight:600}
      .head .go:hover{background:#066852}
      #pvtext{white-space:pre-wrap;overflow-wrap:anywhere}
      .err{color:#b45309}
      .hint{margin-top:4px;font-size:11px;color:#64748b}
    </style>
    <div class="bar" id="bar" hidden>
      <div class="head">
        <strong id="pvtitle"></strong>
        <span class="sp"></span>
        <button id="pvapply" class="go" type="button"></button>
        <button id="pvclose" title="关闭" type="button">×</button>
      </div>
      <div id="pvtext"></div>
      <div id="pvhint" class="hint" hidden></div>
    </div>`;
    document.documentElement.appendChild(pvHost);

    const $p = (id) => pvShadow.getElementById(id);
    $p('bar').onmousedown = (e) => e.preventDefault(); // Keep focus inside WhatsApp composer
    $p('pvclose').onclick = () => hidePreview();
    $p('pvapply').onclick = () => {
      if (pvState.mode === 'done') void undoReplace();
      else void applyTranslation();
    };
  }
}

function $p(id) {
  return pvShadow ? pvShadow.getElementById(id) : null;
}

function placeBar() {
  const bar = $p('bar');
  if (!bar) return;
  const f = document.querySelector('#main footer') || (getComposer() && getComposer().closest('footer'));
  if (!f) return;
  const r = f.getBoundingClientRect();
  bar.style.left = `${Math.max(8, r.left + 12)}px`;
  bar.style.width = `${Math.max(260, Math.min(r.width - 24, 760))}px`;
  bar.style.bottom = `${Math.max(56, window.innerHeight - r.top + 8)}px`;
}

function showBar(mode, title, text, applyLabel, isErr, hintText) {
  ensureStylesAndPreviewBar();
  const bar = $p('bar');
  if (!bar) return;
  pvState.mode = mode;
  $p('pvtitle').textContent = title;
  $p('pvtext').textContent = text;
  $p('pvtext').className = isErr ? 'err' : '';
  const btn = $p('pvapply');
  btn.hidden = !applyLabel;
  btn.textContent = applyLabel || '';
  const hint = $p('pvhint');
  if (hint) {
    hint.hidden = !hintText;
    hint.textContent = hintText || '';
  }
  bar.hidden = false;
  placeBar();
}

function hidePreview() {
  const bar = $p('bar');
  if (bar) bar.hidden = true;
  pvState.mode = '';
}

/* ============================== Backend Bridge Translation ============================== */
let activeTranslations = 0;
const MAX_CONCURRENT = 3;
const translateQueue = [];
const memCache = new Map();

function requestTranslate(text, sourceLang, targetLang) {
  const clean = String(text ?? '').trim();
  if (!clean) return Promise.resolve('');
  const cacheKey = `${sourceLang || ''}>${targetLang}\n${clean}`;
  if (memCache.has(cacheKey)) return Promise.resolve(memCache.get(cacheKey));

  return ipcRenderer
    .invoke('social:translate-req', {
      platform,
      text: clean.slice(0, 2000),
      ...(sourceLang ? { sourceLang } : {}),
      targetLang,
    })
    .then((res) => {
      if (res && typeof res.translated === 'string' && res.translated.trim()) {
        const out = res.translated.trim();
        if (memCache.size > 600) {
          const first = memCache.keys().next().value;
          if (first) memCache.delete(first);
        }
        memCache.set(cacheKey, out);
        return out;
      }
      if (res && res.error) throw new Error(res.error);
      return '';
    });
}

/* ============================== Active Chat Header Detection ============================== */
function extractPhoneCandidate(text) {
  if (!text) return '';
  const match = text.match(/\+?\d[\d\s\-()]{6,20}\d/);
  return match ? match[0].trim() : '';
}

function reportActiveChat(force = false) {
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
    const heading = document.querySelector(
      'main header h2, main header span[dir="auto"], section header span[dir="auto"]',
    );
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

  const nextChat = title || phone || handle;
  if (nextChat && nextChat !== currentChat) {
    currentChat = nextChat;
    hidePreview();
  }

  const eff = effectiveLang();
  const reportKey = `${platform}|${title}|${phone}|${handle}|${eff.lang}|${eff.source}`;
  if ((force || reportKey !== lastReportedChatKey) && (title || phone || handle)) {
    lastReportedChatKey = reportKey;
    ipcRenderer.send('social:chat-changed', {
      platform,
      title,
      phone,
      handle,
      chatLang: eff.lang,
      chatLangSource: eff.source,
    });
  }
}

/* ============================== WhatsApp Message DOM Reader (v4.0) ============================== */
const EXCLUDED =
  '[data-wa-local-result], [data-testid="quoted-message"], [data-testid="quoted-message-text"], [data-testid="reactions-container"], [data-testid="quoted-message-preview"]';

function messageNodes(row) {
  const nodes = Array.from(row.querySelectorAll('.selectable-text, [data-testid="msg-text"]')).filter(
    (n) => !n.closest(EXCLUDED),
  );
  return nodes.filter((n) => !nodes.some((other) => other !== n && other.contains(n)));
}

function readableText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.nodeValue || '';
  if (node.nodeType !== 1 || (node.matches && node.matches(EXCLUDED))) return '';
  if (node.tagName === 'BR') return '\n';
  if (node.tagName === 'IMG') return node.getAttribute('alt') || '';
  const content = Array.from(node.childNodes, readableText).join('');
  return /^(DIV|P|LI|UL|OL|BLOCKQUOTE)$/.test(node.tagName) ? `\n${content}\n` : content;
}

function messageText(row) {
  return messageNodes(row)
    .map(readableText)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isOutgoing(row) {
  return (
    row.matches('.message-out, [data-id^="true_"]') ||
    Boolean(row.closest('.message-out, [data-id^="true_"]')) ||
    Boolean(row.querySelector('.message-out'))
  );
}

function messageRows(incomingOnly = false) {
  const area =
    document.querySelector('#main') ||
    document.querySelector('[data-testid="conversation-panel-messages"]') ||
    null;
  if (!area) return [];
  let rows = Array.from(area.querySelectorAll('.message-in, .message-out, [data-id^="true_"], [data-id^="false_"]'));
  if (!rows.length) {
    rows = Array.from(area.querySelectorAll('.selectable-text, [data-testid="msg-text"]'))
      .filter((n) => !n.closest(EXCLUDED))
      .map((n) => n.closest('[data-id], [role="row"]'))
      .filter(Boolean);
  }
  rows = Array.from(new Set(rows));
  rows = rows.filter((row) => !rows.some((other) => other !== row && row.contains(other)));
  return rows.filter((row) => {
    if ((incomingOnly || settings.scope === 'incoming') && isOutgoing(row)) return false;
    const r = row.getBoundingClientRect();
    return r.height > 0 && r.width > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
  });
}

const detCache = new WeakMap();
const rowSignature = new WeakMap();

function detectRow(row, text) {
  const c = detCache.get(row);
  if (c && c.text === text) return c;
  const e = { text, res: detectLang(text), learned: false };
  detCache.set(row, e);
  return e;
}

function drainQueue() {
  while (settings.auto && activeTranslations < MAX_CONCURRENT && translateQueue.length > 0) {
    const job = translateQueue.shift();
    if (!job || !job.row.isConnected) continue;
    activeTranslations += 1;
    requestTranslate(job.original, job.lang, 'zh')
      .then((translated) => {
        if (!job.row.isConnected || messageText(job.row) !== job.original) return;
        if (!translated || translated === job.original) {
          rowSignature.set(job.row, job.signature);
          return;
        }
        let result = job.row.querySelector('[data-wa-local-result]');
        if (!result) {
          result = document.createElement('div');
          result.setAttribute('data-wa-local-result', '');
          const anchor = messageNodes(job.row).at(-1);
          (anchor?.parentElement || job.row).append(result);
        }
        result.removeAttribute('data-wa-local-error');
        result.textContent = `中文译文（${lname(job.lang)}）· ${translated}`;
        rowSignature.set(job.row, job.signature);
      })
      .catch((err) => {
        if (!job.row.isConnected) return;
        let result = job.row.querySelector('[data-wa-local-result]');
        if (!result) {
          result = document.createElement('div');
          result.setAttribute('data-wa-local-result', '');
          const anchor = messageNodes(job.row).at(-1);
          (anchor?.parentElement || job.row).append(result);
        }
        result.setAttribute('data-wa-local-error', '');
        result.textContent = `翻译未完成 · ${(err && err.message) || '请稍后重试'}`;
      })
      .finally(() => {
        activeTranslations = Math.max(0, activeTranslations - 1);
        drainQueue();
      });
  }
}

function scanWhatsAppMessages(force = false) {
  if (platform !== 'whatsapp') return;
  // Learn incoming customer language even if auto-translate is off
  let learnedNew = false;
  for (const row of messageRows(true)) {
    const text = messageText(row);
    if (!text || text.length > 4000) continue;
    const e = detectRow(row, text);
    if (!e.learned && isSure(e.res)) {
      e.learned = true;
      learnLang(e.res.lang);
      learnedNew = true;
    }
  }
  if (learnedNew) reportActiveChat(true);

  if (!settings.auto && !force) return;
  const eff = effectiveLang();
  const rows = messageRows(false).slice(-24);
  for (const row of rows) {
    const original = messageText(row);
    if (!original || original.length > 2000) continue;
    const e = detectRow(row, original);
    if (!e.res.letters) continue;
    const lang = (isSure(e.res) ? e.res.lang : null) || eff.lang;
    if (isZh(lang)) continue;
    const signature = `${lang}>zh\n${original}`;
    const existing = row.querySelector('[data-wa-local-result]');
    if (!force && rowSignature.get(row) === signature && existing && !existing.hasAttribute('data-wa-local-error')) {
      continue;
    }
    if (translateQueue.some((j) => j.row === row && j.signature === signature)) continue;
    translateQueue.push({ row, original, lang, signature });
  }
  drainQueue();
}

/* ============================== Composer: Live Chinese Preview + Enter Interception ============================== */
function getComposer() {
  if (platform === 'whatsapp') {
    return (
      document.querySelector('#main footer div[contenteditable="true"][role="textbox"]') ||
      document.querySelector('#main footer div[contenteditable="true"]')
    );
  }
  if (platform === 'instagram') {
    return document.querySelector('div[role="textbox"][contenteditable="true"], textarea[placeholder]');
  }
  return document.querySelector('.msg-form__contenteditable[contenteditable="true"], div[role="textbox"][contenteditable="true"]');
}

function composeText(el) {
  if (!el) return '';
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el.value.trim();
  return readableText(el)
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function looksChinese(t) {
  const han = countRe(t, /\p{Script=Han}/gu);
  if (!han) return false;
  if (countRe(t, /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)) return false;
  return han / Math.max(1, countRe(t, /\p{L}/gu)) >= 0.25;
}

function needsTranslate(t) {
  return looksChinese(t) && !isZh(effectiveLang().lang);
}

async function setComposerText(el, text) {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    el.focus();
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  const flat = (s) => s.replace(/\s+/g, '');
  const ok = () => flat(composeText(el)) === flat(text);
  suppressUntil = Date.now() + 900;
  el.focus();
  document.execCommand('selectAll', false, null);
  try {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  } catch {}
  await sleep(140);
  if (ok()) return true;
  el.focus();
  document.execCommand('selectAll', false, null);
  document.execCommand('insertText', false, text);
  await sleep(140);
  if (ok()) return true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {}
  return false;
}

async function updatePreview() {
  if (platform !== 'whatsapp') return;
  const seq = ++previewSeq;
  const el = getComposer();
  if (!el || !settings.live) {
    hidePreview();
    return;
  }
  const text = composeText(el);
  if (pvState.mode === 'done') {
    if (text.replace(/\s+/g, '') === pvState.out.replace(/\s+/g, '')) return;
    hidePreview();
  }
  if (!needsTranslate(text)) {
    hidePreview();
    return;
  }
  const tgt = effectiveLang().lang;
  showBar('loading', `译文预览（${lname(tgt)}）`, '正在翻译…', '', false, '');
  try {
    const out = await requestTranslate(text, 'zh', tgt);
    if (seq !== previewSeq || composeText(getComposer() || el) !== text) return;
    if (!out) {
      showBar('error', '译文预览', '未能获取译文，请检查系统 AI 设置', '', true, '');
      return;
    }
    pvState = { mode: 'ready', original: text, out, lang: tgt };
    showBar(
      'ready',
      `译文预览（${lname(tgt)}）`,
      out,
      '替换输入框 · Alt+Enter',
      false,
      settings.intercept ? '直接按 Enter 也会先替换成译文（不会误发中文），核对后再按一次 Enter 发送' : '点击按钮或按 Alt+Enter 替换为外语',
    );
  } catch (e) {
    if (seq !== previewSeq) return;
    showBar('error', '译文预览', (e && e.message) || '翻译服务暂时不可用', '', true, '');
  }
}

function schedulePreview() {
  clearTimeout(pvTimer);
  pvTimer = setTimeout(() => void updatePreview(), 550);
}

async function applyTranslation() {
  if (platform !== 'whatsapp' || composeBusy) return;
  const el = getComposer();
  if (!el) return;
  const text = composeText(el);
  if (!looksChinese(text)) return;
  const tgt = effectiveLang().lang;
  if (isZh(tgt)) return;
  composeBusy = true;
  try {
    let out;
    if (pvState.mode === 'ready' && pvState.original === text && pvState.lang === tgt) {
      out = pvState.out;
    } else {
      showBar('loading', `正在译成${lname(tgt)}…`, text, '', false, '');
      out = await requestTranslate(text, 'zh', tgt);
    }
    if (!out) {
      showBar('error', '翻译未完成（消息未发送）', '未能获取译文，请稍后重试', '', true, '');
      return;
    }
    if (composeText(getComposer() || el) !== text) return;
    const ok = await setComposerText(el, out);
    if (ok) {
      pvState = { mode: 'done', original: text, out, lang: tgt };
      showBar(
        'done',
        `已替换为${lname(tgt)}译文`,
        `原中文：${text}`,
        '撤销',
        false,
        '报价、金额、数量与交期请核对后再按一次 Enter 发送',
      );
    } else {
      showBar('error', '未能自动替换', '译文已复制到剪贴板，请按 Ctrl+A 再 Ctrl+V 粘贴', '', true, '');
    }
  } catch (e) {
    showBar('error', '翻译未完成（消息未发送）', (e && e.message) || '翻译失败', '', true, '');
  } finally {
    composeBusy = false;
  }
}

async function undoReplace() {
  const el = getComposer();
  if (!el || !pvState.original) return;
  await setComposerText(el, pvState.original);
  hidePreview();
}

/* ============================== Event Listeners (Intercept + Shortcuts) ============================== */
document.addEventListener(
  'keydown',
  (e) => {
    if (platform !== 'whatsapp') return;
    const el = getComposer();
    if (!el || !(e.target === el || el.contains(e.target))) return;
    if (e.isComposing || e.keyCode === 229 || e.key !== 'Enter') return;
    // Alt+Enter always translates & replaces immediately without sending
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      void applyTranslation();
      return;
    }
    if (e.shiftKey || e.ctrlKey || e.metaKey || !settings.intercept) return;
    const current = composeText(el);
    if (composeBusy && looksChinese(current)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (needsTranslate(current)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      void applyTranslation();
    }
  },
  true,
);

document.addEventListener(
  'click',
  (e) => {
    if (platform !== 'whatsapp' || !settings.intercept) return;
    const btn =
      e.target &&
      e.target.closest &&
      e.target.closest('[data-icon="send"], [data-testid="send"], button[aria-label="Send"], button[aria-label="发送"]');
    if (!btn || !btn.closest('footer')) return;
    const el = getComposer();
    if (el && needsTranslate(composeText(el))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      void applyTranslation();
    }
  },
  true,
);

const onTyping = (e) => {
  if (platform !== 'whatsapp' || Date.now() < suppressUntil) return;
  const el = getComposer();
  if (el && e.target && (e.target === el || el.contains(e.target))) {
    schedulePreview();
  }
};
for (const ev of ['input', 'keyup', 'compositionend']) {
  document.addEventListener(ev, onTyping, true);
}
window.addEventListener('resize', () => {
  const bar = $p('bar');
  if (bar && !bar.hidden) placeBar();
});

/* ============================== IPC From CRM Renderer ============================== */
ipcRenderer.on('social:translator-settings', (_event, next) => {
  if (!next || typeof next !== 'object') return;
  const prevManual = settings.manualLang;
  const prevScope = settings.scope;
  settings.auto = typeof next.auto === 'boolean' ? next.auto : settings.auto;
  settings.scope = next.scope === 'incoming' || next.scope === 'both' ? next.scope : settings.scope;
  settings.live = typeof next.live === 'boolean' ? next.live : settings.live;
  settings.intercept = typeof next.intercept === 'boolean' ? next.intercept : settings.intercept;
  if (typeof next.manualLang === 'string' && next.manualLang) {
    settings.manualLang = next.manualLang;
    if (currentChat) {
      chatState(currentChat).manual = next.manualLang === 'auto' ? null : next.manualLang;
    }
  }
  if (document.body) {
    document.body.classList.toggle('gcrm-tr-hidden', !settings.auto);
  }
  if (!settings.live) hidePreview();
  else schedulePreview();
  if (prevManual !== settings.manualLang || prevScope !== settings.scope) {
    reportActiveChat(true);
  }
  if (settings.auto) scanWhatsAppMessages(false);
});

ipcRenderer.on('social:scan-now', () => {
  scanWhatsAppMessages(true);
});

ipcRenderer.on('social:inject-text-req', async (_event, payload) => {
  const el = getComposer();
  if (!el) {
    ipcRenderer.send('social:inject-text-res', {
      reqId: payload?.reqId,
      result: { ok: false, reason: '未找到聊天输入框，请先在左侧点开一个对话窗口' },
    });
    return;
  }
  const ok = await setComposerText(el, String(payload?.text ?? ''));
  ipcRenderer.send('social:inject-text-res', {
    reqId: payload?.reqId,
    result: ok
      ? { ok: true }
      : { ok: false, reason: '未能自动替换，已为您复制话术，请按 Ctrl+V 粘贴' },
  });
});

/* ============================== Page Observer ============================== */
let scanTimer = null;
function scheduleScan() {
  clearTimeout(scanTimer);
  scanTimer = setTimeout(() => {
    ensureStylesAndPreviewBar();
    reportActiveChat(false);
    scanWhatsAppMessages(false);
  }, 450);
}

window.addEventListener('DOMContentLoaded', () => {
  ensureStylesAndPreviewBar();
  const observer = new MutationObserver((records) => {
    const relevant = records.some(
      (r) =>
        (!pvHost || !pvHost.contains(r.target)) &&
        !(r.target.closest && r.target.closest('[data-wa-local-result]')),
    );
    if (relevant) scheduleScan();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('scroll', scheduleScan, true);
  setInterval(() => {
    if (!document.hidden) {
      reportActiveChat(false);
      if (settings.auto) scanWhatsAppMessages(false);
    }
  }, 4000);
  scheduleScan();
});
