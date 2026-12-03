'use strict';
const {
  app,
  BrowserWindow,
  Menu,
  WebContentsView,
  clipboard,
  dialog,
  ipcMain,
  net,
  session,
  shell,
} = require('electron');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { inspectBundleSource } = require('./bundle-import.cjs');
const { isStandaloneAvailable, createStandaloneManager } = require('./standalone.cjs');
const { DEFAULT_UPDATE_REPO, checkForUpdates, downloadInstaller } = require('./updater.cjs');

const DEFAULT_CRM_URL = process.env.CRM_URL || 'http://127.0.0.1:5173';

const SOCIAL_CONFIG = {
  whatsapp: {
    url: 'https://web.whatsapp.com',
    partition: 'persist:social-whatsapp',
    allowedHosts: ['web.whatsapp.com', 'whatsapp.com'],
  },
  instagram: {
    url: 'https://www.instagram.com/direct/inbox/',
    partition: 'persist:social-instagram',
    allowedHosts: ['instagram.com', 'www.instagram.com', 'facebook.com', 'www.facebook.com'],
  },
  linkedin: {
    url: 'https://www.linkedin.com/messaging/',
    partition: 'persist:social-linkedin',
    allowedHosts: ['linkedin.com', 'www.linkedin.com'],
  },
};

function configPath() {
  return path.join(app.getPath('userData'), 'globalcrm-desktop.json');
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(configPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed ? parsed : {};
  } catch {
    return {};
  }
}

function saveConfig(patch) {
  try {
    const merged = { ...loadConfig(), ...patch };
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(merged, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function buildStandardChromeUserAgent() {
  const chromeVer = process.versions.chrome || '134.0.0.0';
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVer} Safari/537.36`;
}

function isSafeHttpUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

let mainWindow = null;
let splashWindow = null;
let progressWindow = null;
let standaloneManager = null;
let standaloneInfo = null;
let activeCrmUrl = DEFAULT_CRM_URL;
let isQuittingFinal = false;
let isImportingBundle = false;
let isCheckingOrUpdating = false;
let activeDownloadAbort = null;
const socialViews = new Map();
let activeSocialPlatform = null;
let bypassBeforeUnload = false;
let translatorSettings = {
  auto: true,
  scope: 'both',
  live: true,
  intercept: true,
  manualLang: 'auto',
};

const pendingTranslates = new Map();
const pendingInjects = new Map();

function clearPendingBridgeCalls() {
  for (const done of pendingTranslates.values()) {
    try {
      done({ translated: null });
    } catch {
      // Ignore
    }
  }
  pendingTranslates.clear();
  for (const done of pendingInjects.values()) {
    try {
      done({ ok: false, reason: '页面已刷新或关闭' });
    } catch {
      // Ignore
    }
  }
  pendingInjects.clear();
}

function destroyAllSocialViews() {
  hideAllSocialViews();
  clearPendingBridgeCalls();
  for (const view of socialViews.values()) {
    try {
      if (view.webContents && !view.webContents.isDestroyed()) {
        view.webContents.close({ waitForBeforeUnload: false });
      }
    } catch {
      // Ignore
    }
  }
  socialViews.clear();
}

function reloadCurrentPage(crmUrl) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  hideAllSocialViews();
  clearPendingBridgeCalls();
  const wc = mainWindow.webContents;
  const currentUrl = wc.getURL() || '';
  if (!currentUrl.startsWith('http://') && !currentUrl.startsWith('https://')) {
    void mainWindow.loadURL(crmUrl);
    return;
  }
  wc.reloadIgnoringCache();
}

function ensureSocialView(platform) {
  if (!SOCIAL_CONFIG[platform]) return null;
  if (socialViews.has(platform)) return socialViews.get(platform);

  const cfg = SOCIAL_CONFIG[platform];
  const socialSession = session.fromPartition(cfg.partition, { cache: true });
  const ua = buildStandardChromeUserAgent();
  socialSession.setUserAgent(ua);

  const view = new WebContentsView({
    webPreferences: {
      partition: cfg.partition,
      preload: path.join(__dirname, 'social-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  const wc = view.webContents;
  wc.setUserAgent(ua);

  // Never let an embedded social page's beforeunload trap window reload or app close
  wc.on('will-prevent-unload', (event) => {
    event.preventDefault();
  });

  // External links open in the OS browser instead of hijacking the embedded view
  wc.setWindowOpenHandler(({ url }) => {
    if (isSafeHttpUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  wc.on('did-finish-load', () => {
    wc.send('social:translator-settings', translatorSettings);
    mainWindow?.webContents.send('social:view-status', { platform, state: 'ready' });
  });

  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    mainWindow?.webContents.send('social:view-status', {
      platform,
      state: 'error',
      detail: `${errorDescription} (${validatedURL})`,
    });
  });

  void wc.loadURL(cfg.url, { userAgent: ua });
  socialViews.set(platform, view);
  return view;
}

function hideAllSocialViews() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  for (const view of socialViews.values()) {
    try {
      mainWindow.contentView.removeChildView(view);
    } catch {
      // Not attached
    }
  }
  activeSocialPlatform = null;
}

function clampBoundsToWindow(bounds) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return {
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
      width: Math.max(100, Math.round(bounds.width)),
      height: Math.max(100, Math.round(bounds.height)),
    };
  }
  const [contentW, contentH] = mainWindow.getContentSize();
  const x = Math.max(0, Math.min(contentW - 100, Math.round(bounds.x)));
  const y = Math.max(0, Math.min(contentH - 100, Math.round(bounds.y)));
  const width = Math.max(100, Math.min(contentW - x, Math.round(bounds.width)));
  const height = Math.max(100, Math.min(contentH - y, Math.round(bounds.height)));
  return { x, y, width, height };
}

function mountSocialView(platform, bounds) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const view = ensureSocialView(platform);
  if (!view) return;

  for (const [key, existing] of socialViews.entries()) {
    if (key !== platform) {
      try {
        mainWindow.contentView.removeChildView(existing);
      } catch {
        // Ignore
      }
    }
  }

  try {
    mainWindow.contentView.addChildView(view);
  } catch {
    // Already attached
  }
  view.setBounds(clampBoundsToWindow(bounds));
  activeSocialPlatform = platform;
  view.webContents.send('social:translator-settings', translatorSettings);
  if (!view.webContents.isLoading()) {
    mainWindow.webContents.send('social:view-status', { platform, state: 'ready' });
  }
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function escapeHtml(text) {
  return String(text || '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function openProgressWindow({ title, subtitle, initialMessage, cancellable = false, onCancel = null }) {
  closeProgressWindow();
  progressWindow = new BrowserWindow({
    width: 460,
    height: cancellable ? 260 : 230,
    resizable: false,
    minimizable: false,
    maximizable: false,
    frame: cancellable,
    closable: cancellable,
    backgroundColor: '#faf8f5',
    show: true,
    center: true,
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
    modal: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  progressWindow.setMenuBarVisibility(false);

  if (cancellable && typeof onCancel === 'function') {
    progressWindow.on('closed', () => {
      progressWindow = null;
      onCancel();
    });
  } else {
    progressWindow.on('closed', () => {
      progressWindow = null;
    });
  }

  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
    *{box-sizing:border-box}
    body{margin:0;height:100vh;background:#faf8f5;color:#1c1917;font-family:"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;display:flex;align-items:center;justify-content:center;border:${cancellable ? '0' : '1px solid #e7e1d7'}}
    .box{width:100%;padding:26px 32px;text-align:left}
    .brand{display:flex;align-items:center;gap:10px;margin-bottom:14px}
    .badge{width:32px;height:32px;border-radius:9px;background:linear-gradient(135deg,#292524,#1c1917);color:#fff;font-weight:800;font-size:15px;display:flex;align-items:center;justify-content:center}
    h1{margin:0;font-size:16px;font-weight:700}
    .sub{font-size:12px;color:#78716c;margin-top:2px}
    #msg{font-size:13px;color:#44403c;margin:14px 0 8px;min-height:20px}
    .bar-bg{height:7px;width:100%;border-radius:999px;background:#ebe5dc;overflow:hidden}
    #bar{height:100%;width:10%;border-radius:999px;background:linear-gradient(90deg,#d97706,#92400e);transition:width .2s ease}
    #meta{margin-top:10px;font-size:12px;color:#78716c;min-height:18px}
    .tip{margin-top:10px;font-size:11.5px;color:#a8a29e}
  </style></head><body><div class="box">
    <div class="brand">
      <div class="badge">G</div>
      <div><h1>${escapeHtml(title)}</h1><div class="sub">${escapeHtml(subtitle || '请稍候，完成后将自动继续')}</div></div>
    </div>
    <div id="msg">${escapeHtml(initialMessage || '正在处理…')}</div>
    <div class="bar-bg"><div id="bar"></div></div>
    <div id="meta"></div>
    <div class="tip">${cancellable ? '关闭此窗口可取消本次下载，不会影响现有数据' : '处理过程中请勿强行关闭电脑或程序'}</div>
  </div></body></html>`;
  void progressWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

function updateProgressWindow(message, percent, metaText = '') {
  if (!progressWindow || progressWindow.isDestroyed()) return;
  const safeMsg = JSON.stringify(String(message || ''));
  const safeMeta = JSON.stringify(String(metaText || ''));
  const safePct = Math.max(3, Math.min(100, Number(percent) || 10));
  void progressWindow.webContents
    .executeJavaScript(
      `document.getElementById('msg').textContent=${safeMsg};` +
      `document.getElementById('bar').style.width='${safePct}%';` +
      `document.getElementById('meta').textContent=${safeMeta};`,
    )
    .catch(() => {});
}

function closeProgressWindow() {
  if (progressWindow && !progressWindow.isDestroyed()) {
    const win = progressWindow;
    progressWindow = null;
    win.destroy();
  }
}

function showCredentialsDialog() {
  if (!standaloneManager) return;
  const imported = standaloneManager.getImportedBundleInfo();
  if (imported) {
    const users = Array.isArray(imported.keptUsers) && imported.keptUsers.length > 0
      ? imported.keptUsers.map((u) => `${u.username}（${u.role}）`).join('、')
      : '原生产环境对应项目账号';
    dialog.showMessageBoxSync(mainWindow || undefined, {
      type: 'info',
      title: '本机业务数据包信息',
      message: `当前已导入业务：${imported.projectName}`,
      detail:
        `业务标识：${imported.bundleKey}\n` +
        `导入时间：${imported.importedAt}\n` +
        `可用团队账号：${users}\n\n` +
        `请直接使用原生产环境团队账号与密码登录。\n本机数据目录：${standaloneManager.getDataDir()}`,
      buttons: ['知道了'],
    });
    return;
  }

  const creds = standaloneManager.getCredentials();
  if (!creds) return;
  const res = dialog.showMessageBoxSync(mainWindow || undefined, {
    type: 'info',
    title: 'GlobalCRM 本机初始管理员账号',
    message: `账号：${creds.username}\n初始密码：${creds.password}`,
    detail:
      `此密码由本机首次启动自动生成，仅保存在本机数据目录：\n${standaloneManager.getDataDir()}\n\n登录成功后可在「用户管理 / 个人设置」中自行修改密码。`,
    buttons: ['复制密码并关闭', '知道了'],
    defaultId: 0,
    cancelId: 1,
  });
  if (res === 0) {
    clipboard.writeText(creds.password);
  }
}

async function handleImportBusinessBundle() {
  if (!standaloneManager) return;
  if (isImportingBundle || isCheckingOrUpdating) {
    dialog.showMessageBoxSync(mainWindow || undefined, {
      type: 'info',
      title: '正在处理其他任务',
      message: '当前正在执行数据导入或软件更新，请等待完成后再操作。',
      buttons: ['知道了'],
    });
    return;
  }

  const pickMode = await dialog.showMessageBox(mainWindow || undefined, {
    type: 'question',
    title: '导入业务数据包',
    message: '请选择您要导入的业务数据包形式',
    detail:
      '支持直接选择导出的业务文件夹（例如 genesis 目录），也支持选择单个 .zip / .tar.gz 压缩包。\n' +
      '导入前会自动备份当前本机数据；WhatsApp / LinkedIn / Instagram 等社媒登录状态不会受到影响。',
    buttons: ['选择业务文件夹', '选择压缩包 (.zip / .tar.gz)', '取消'],
    defaultId: 0,
    cancelId: 2,
  });
  if (pickMode.response === 2) return;

  const openOpts =
    pickMode.response === 0
      ? {
          title: '选择 GlobalCRM 业务数据包文件夹（包含 bundle-manifest.json）',
          properties: ['openDirectory'],
        }
      : {
          title: '选择 GlobalCRM 业务数据包压缩文件',
          properties: ['openFile'],
          filters: [
            { name: 'GlobalCRM 业务数据包', extensions: ['zip', 'gz', 'tgz'] },
            { name: '所有文件', extensions: ['*'] },
          ],
        };

  const picked = await dialog.showOpenDialog(mainWindow || undefined, openOpts);
  if (picked.canceled || !picked.filePaths || !picked.filePaths[0]) return;

  const selectedPath = picked.filePaths[0];
  isImportingBundle = true;
  let inspected = null;

  try {
    openProgressWindow({
      title: '正在校验业务数据包',
      subtitle: '完整性校验中（尚未修改任何本机数据）',
      initialMessage: '正在核对清单与 SHA-256 校验值…',
    });
    updateProgressWindow('正在核对清单与 SHA-256 校验值…', 35);

    inspected = await inspectBundleSource(selectedPath);
    closeProgressWindow();

    const m = inspected.manifest;
    const customers = (m.collectionCounts && m.collectionCounts.customers) || 0;
    const mails = (m.collectionCounts && m.collectionCounts.mailmessages) || 0;
    const uploadsCount = (m.uploads && m.uploads.fileCount) || 0;
    const semanticText = m.semanticIndex && m.semanticIndex.included ? ' · 含知识库语义索引' : '';
    const usersList = Array.isArray(m.keptUsers) && m.keptUsers.length > 0
      ? m.keptUsers.map((u) => `${u.username}（${u.role}）`).join('、')
      : '无';

    const confirm = await dialog.showMessageBox(mainWindow || undefined, {
      type: 'warning',
      title: '确认导入业务数据包',
      message: `校验通过！确认导入「${m.project.name}」业务数据？`,
      detail:
        `业务标识：${m.bundleKey}（项目代码：${m.project.code}）\n` +
        `导出时间：${m.exportedAt || '未知'}\n` +
        `包含内容：客户 ${customers} 条 · 邮件 ${mails} 封 · 附件 ${uploadsCount} 个${semanticText}\n` +
        `团队账号：${usersList}\n\n` +
        '导入前会自动把本机原有数据完整备份至 standalone-data\\backups 目录；\n' +
        '导入并重启本地服务后，请使用原生产环境的团队账号和密码登录。',
      buttons: ['确认导入并重启本地服务', '取消'],
      defaultId: 0,
      cancelId: 1,
    });
    if (confirm.response !== 0) return;

    hideAllSocialViews();
    clearPendingBridgeCalls();
    openProgressWindow({
      title: `正在导入「${m.project.name}」`,
      subtitle: '正在备份原数据并恢复业务数据库与附件',
      initialMessage: '准备开始导入…',
    });

    const nextInfo = await standaloneManager.importBundle(inspected, (msg, pct) => {
      updateProgressWindow(msg, pct);
    });

    standaloneInfo = nextInfo;
    activeCrmUrl = nextInfo.url;
    buildAppMenu(activeCrmUrl);

    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.webContents.session
        .clearStorageData({ storages: ['cookies', 'localstorage', 'cachestorage'] })
        .catch(() => {});
      await mainWindow.loadURL(activeCrmUrl);
    }

    closeProgressWindow();

    await dialog.showMessageBox(mainWindow || undefined, {
      type: 'info',
      title: '业务数据包导入成功',
      message: `已成功导入「${m.project.name}」业务数据！`,
      detail:
        `已恢复客户 ${customers} 条、邮件 ${mails} 封、附件 ${uploadsCount} 个${nextInfo.semanticRestored ? '以及知识库向量索引' : ''}。\n` +
        `可用团队账号：${usersList}\n\n` +
        `原数据备份位置：\n${nextInfo.backupDir}\n\n` +
        '现在请直接使用原团队账号与密码登录工作台。',
      buttons: ['开始使用'],
    });
  } catch (err) {
    closeProgressWindow();
    const detail = err && err.message ? err.message : String(err);
    await dialog.showMessageBox(mainWindow || undefined, {
      type: 'error',
      title: '导入业务数据包失败',
      message: '未能完成业务数据包导入',
      detail: `${detail}\n\n如已触发恢复流程，系统已自动回滚保留原有本机数据。`,
      buttons: ['知道了'],
    });
  } finally {
    if (inspected) {
      inspected.cleanup();
    }
    isImportingBundle = false;
  }
}

async function handleCheckForUpdates({ silent = false } = {}) {
  if (isImportingBundle || isCheckingOrUpdating) {
    if (!silent) {
      dialog.showMessageBoxSync(mainWindow || undefined, {
        type: 'info',
        title: '检查更新',
        message: '当前正在检查更新或执行数据导入，请稍候。',
        buttons: ['知道了'],
      });
    }
    return;
  }

  isCheckingOrUpdating = true;
  const currentVersion = app.getVersion();
  const savedCfg = loadConfig();
  const updateRepo = process.env.GLOBALCRM_UPDATE_REPO || savedCfg.updateRepo || DEFAULT_UPDATE_REPO;
  const apiBaseUrl = process.env.GLOBALCRM_UPDATE_API_BASE || 'https://api.github.com';
  const allowLoopback = apiBaseUrl.startsWith('http://127.0.0.1') || apiBaseUrl.startsWith('http://localhost');
  const fetchFn = (...args) => net.fetch(...args);

  try {
    const result = await checkForUpdates({
      currentVersion,
      repo: updateRepo,
      apiBaseUrl,
      fetchFn,
    });

    if (result.status === 'up-to-date') {
      if (!silent) {
        await dialog.showMessageBox(mainWindow || undefined, {
          type: 'info',
          title: '检查更新',
          message: `当前已是最新版本（v${currentVersion}）`,
          detail: `更新源：GitHub Releases（${updateRepo}）`,
          buttons: ['知道了'],
        });
      }
      return;
    }

    if (result.status === 'no-installer-asset') {
      if (!silent) {
        const res = await dialog.showMessageBox(mainWindow || undefined, {
          type: 'info',
          title: '发现新版本标签',
          message: `GitHub 上已有新版本 v${result.latestVersion}（当前 v${currentVersion}）`,
          detail: '该版本尚未上传 Windows 安装包（.exe），您可以稍后再试或前往发布页查看。',
          buttons: ['前往 GitHub 发布页', '关闭'],
          defaultId: 0,
          cancelId: 1,
        });
        if (res.response === 0 && isSafeHttpUrl(result.releaseUrl)) {
          void shell.openExternal(result.releaseUrl);
        }
      }
      return;
    }

    if (silent && savedCfg.skippedUpdateVersion === result.latestVersion) {
      return;
    }

    const notesClean = result.releaseNotes
      ? `\n更新说明：\n${result.releaseNotes.slice(0, 420)}${result.releaseNotes.length > 420 ? '…' : ''}\n`
      : '\n';
    const sizeText = result.asset.size > 0 ? formatBytes(result.asset.size) : '未知大小';
    const shaNote = result.asset.expectedSha256 ? '（支持 SHA-256 完整性校验）' : '';

    const choice = await dialog.showMessageBox(mainWindow || undefined, {
      type: 'info',
      title: '发现 GlobalCRM 新版本',
      message: `发现新版本 v${result.latestVersion}（当前 v${currentVersion}）`,
      detail:
        `安装包：${result.asset.name}（${sizeText}）${shaNote}` +
        `${notesClean}\n` +
        '升级仅更新程序本身，本机客户数据、知识库与 WhatsApp 等社媒登录状态全部完整保留。',
      buttons: ['立即下载并安装', '稍后提醒', '跳过此版本'],
      defaultId: 0,
      cancelId: 1,
    });

    if (choice.response === 2) {
      saveConfig({ skippedUpdateVersion: result.latestVersion });
      return;
    }
    if (choice.response !== 0) return;

    const downloadDir = path.join(os.tmpdir(), 'GlobalCRM-Updates');
    const abortController = new AbortController();
    activeDownloadAbort = abortController;

    openProgressWindow({
      title: `正在下载 GlobalCRM v${result.latestVersion}`,
      subtitle: '正在从 GitHub Releases 下载安装包并进行完整性校验',
      initialMessage: `正在连接并下载 ${result.asset.name}…`,
      cancellable: true,
      onCancel: () => {
        try {
          abortController.abort();
        } catch {
          // Ignore
        }
      },
    });

    const downloaded = await downloadInstaller({
      downloadUrl: result.asset.downloadUrl,
      fileName: result.asset.name,
      expectedSize: result.asset.size,
      expectedSha256: result.asset.expectedSha256,
      destDir: downloadDir,
      signal: abortController.signal,
      fetchFn,
      allowLoopback,
      onProgress: ({ receivedBytes, totalBytes, percent, bytesPerSec }) => {
        const speedText = bytesPerSec > 0 ? ` · ${formatBytes(bytesPerSec)}/s` : '';
        const progressMeta = totalBytes > 0
          ? `已下载 ${formatBytes(receivedBytes)} / ${formatBytes(totalBytes)}（${percent}%）${speedText}`
          : `已下载 ${formatBytes(receivedBytes)}${speedText}`;
        updateProgressWindow(`正在下载 ${result.asset.name}…`, percent, progressMeta);
      },
    });

    activeDownloadAbort = null;
    closeProgressWindow();

    const installConfirm = await dialog.showMessageBox(mainWindow || undefined, {
      type: 'info',
      title: '新版本已就绪',
      message: `GlobalCRM v${result.latestVersion} 已下载并校验完成`,
      detail:
        `安装包路径：${downloaded.filePath}\n` +
        '点击「立即关闭并安装」后，软件会先安全停止本机数据库服务，再自动启动新版安装向导。\n' +
        '安装覆盖完成后打开软件即可继续使用，所有本机数据自动保留。',
      buttons: ['立即关闭并安装', '打开安装包位置', '稍后手动安装'],
      defaultId: 0,
      cancelId: 2,
    });

    if (installConfirm.response === 1) {
      shell.showItemInFolder(downloaded.filePath);
      return;
    }
    if (installConfirm.response !== 0) return;

    bypassBeforeUnload = true;
    destroyAllSocialViews();
    if (standaloneManager) {
      openProgressWindow({
        title: '正在准备安装新版',
        subtitle: '正在安全保存并停止本机数据库服务',
        initialMessage: '正在停止本机服务…',
      });
      updateProgressWindow('正在安全停止本机服务…', 70);
      await standaloneManager.stop().catch(() => {});
      closeProgressWindow();
    }

    const installerChild = spawn(downloaded.filePath, [], {
      detached: true,
      stdio: 'ignore',
    });
    installerChild.unref();

    isQuittingFinal = true;
    app.exit(0);
  } catch (err) {
    activeDownloadAbort = null;
    closeProgressWindow();
    if (err && err.name === 'AbortError') {
      return;
    }
    if (!silent) {
      const detail = err && err.message ? err.message : String(err);
      await dialog.showMessageBox(mainWindow || undefined, {
        type: 'warning',
        title: '检查或下载更新失败',
        message: '未能完成软件更新检查或下载',
        detail: `${detail}\n\n您也可以稍后重试，或直接访问 https://github.com/${updateRepo}/releases 下载最新安装包。`,
        buttons: ['知道了'],
      });
    }
  } finally {
    activeDownloadAbort = null;
    isCheckingOrUpdating = false;
  }
}

function buildAppMenu(crmUrl) {
  const standaloneMenuItems = standaloneManager
    ? [
        { type: 'separator' },
        {
          label: '导入业务数据包…',
          click: () => {
            void handleImportBusinessBundle();
          },
        },
        {
          label: '查看本机登录账号信息…',
          click: () => showCredentialsDialog(),
        },
        {
          label: '打开本机数据目录…',
          click: () => {
            void shell.openPath(standaloneManager.getDataDir());
          },
        },
      ]
    : [
        {
          label: '查看当前服务器地址…',
          click: async () => {
            const res = await dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: '当前连接的 CRM 地址',
              message: `当前地址：${crmUrl}`,
              detail:
                '如需连接其他服务器，可在启动脚本中传入网址，或设置环境变量 CRM_URL 后重启桌面端。',
              buttons: ['知道了'],
            });
            void res;
          },
        },
      ];

  const template = [
    {
      label: 'GlobalCRM',
      submenu: [
        {
          label: '打开今日工作台',
          click: () => {
            hideAllSocialViews();
            void mainWindow?.loadURL(activeCrmUrl);
          },
        },
        {
          label: '打开社媒工作台',
          click: () => {
            const target = new URL('/social-workbench', activeCrmUrl).toString();
            void mainWindow?.loadURL(target);
          },
        },
        { type: 'separator' },
        {
          label: '刷新当前页面',
          accelerator: 'CmdOrCtrl+R',
          click: () => reloadCurrentPage(activeCrmUrl),
        },
        ...standaloneMenuItems,
        { type: 'separator' },
        {
          label: `检查更新（当前 v${app.getVersion()}）…`,
          click: () => {
            void handleCheckForUpdates({ silent: false });
          },
        },
        { type: 'separator' },
        {
          label: '退出桌面端',
          accelerator: 'Alt+F4',
          click: () => {
            bypassBeforeUnload = true;
            destroyAllSocialViews();
            app.quit();
          },
        },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'resetZoom', label: '重置缩放' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '切换全屏' },
        { role: 'toggleDevTools', label: '开发者工具' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createSplashWindow() {
  splashWindow = new BrowserWindow({
    width: 440,
    height: 250,
    resizable: false,
    minimizable: false,
    maximizable: false,
    frame: false,
    backgroundColor: '#faf8f5',
    show: true,
    center: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    body{margin:0;height:100vh;background:#faf8f5;color:#1c1917;font-family:"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;display:flex;align-items:center;justify-content:center;border:1px solid #e7e1d7}
    .box{width:100%;padding:32px 36px;text-align:left}
    .brand{display:flex;align-items:center;gap:10px;margin-bottom:18px}
    .badge{width:34px;height:34px;border-radius:10px;background:linear-gradient(135deg,#292524,#1c1917);color:#fff;font-weight:800;font-size:17px;display:flex;align-items:center;justify-content:center}
    h1{margin:0;font-size:18px;font-weight:700;letter-spacing:-.01em}
    .sub{font-size:12px;color:#78716c;margin-top:2px}
    #msg{font-size:13px;color:#44403c;margin:16px 0 10px;min-height:20px}
    .bar-bg{height:6px;width:100%;border-radius:999px;background:#ebe5dc;overflow:hidden}
    #bar{height:100%;width:12%;border-radius:999px;background:linear-gradient(90deg,#d97706,#92400e);transition:width .25s ease}
    .tip{margin-top:16px;font-size:11.5px;color:#a8a29e}
  </style></head><body><div class="box">
    <div class="brand">
      <div class="badge">G</div>
      <div><h1>GlobalCRM 3.0</h1><div class="sub">单机全功能外贸工作台</div></div>
    </div>
    <div id="msg">正在准备本机运行环境…</div>
    <div class="bar-bg"><div id="bar"></div></div>
    <div class="tip">首次启动需要初始化本机数据库与知识库引擎，请稍候</div>
  </div></body></html>`;
  void splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

function updateSplash(message, percent) {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  const safeMsg = JSON.stringify(String(message));
  const safePct = Math.max(5, Math.min(100, Number(percent) || 10));
  void splashWindow.webContents
    .executeJavaScript(`document.getElementById('msg').textContent=${safeMsg};document.getElementById('bar').style.width='${safePct}%';`)
    .catch(() => {});
}

function closeSplash() {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.close();
  }
  splashWindow = null;
}

function createMainWindow(overrideUrl) {
  const saved = loadConfig();
  const crmUrl = overrideUrl || process.env.CRM_URL || saved.crmUrl || DEFAULT_CRM_URL;
  activeCrmUrl = crmUrl;

  mainWindow = new BrowserWindow({
    title: 'GlobalCRM 桌面工作台',
    width: saved.width || 1440,
    height: saved.height || 920,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#faf8f5',
    show: false,
    webPreferences: {
      partition: 'persist:globalcrm-app',
      preload: path.join(__dirname, 'crm-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    closeSplash();
    mainWindow?.show();
    if (
      standaloneInfo &&
      standaloneInfo.isFirstRun &&
      !standaloneInfo.importedBundle &&
      !process.env.GLOBALCRM_NO_FIRST_RUN_DIALOG
    ) {
      standaloneManager?.acknowledgeFirstRun();
      setTimeout(() => showCredentialsDialog(), 450);
    }
    if (
      process.env.GLOBALCRM_DISABLE_AUTO_UPDATE !== '1' &&
      (app.isPackaged || process.env.GLOBALCRM_ENABLE_UPDATE_CHECK === '1')
    ) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed() && !isImportingBundle) {
          void handleCheckForUpdates({ silent: true });
        }
      }, 8000);
    }
  });

  mainWindow.on('resize', () => {
    if (!mainWindow || mainWindow.isMaximized()) return;
    const [width, height] = mainWindow.getSize();
    saveConfig({ width, height });
  });

  mainWindow.on('close', () => {
    hideAllSocialViews();
  });

  mainWindow.on('closed', () => {
    destroyAllSocialViews();
    mainWindow = null;
  });

  // Electron silently blocks reload & window close when a page has a beforeunload handler
  // unless will-prevent-unload is handled explicitly.
  mainWindow.webContents.on('will-prevent-unload', (event) => {
    if (bypassBeforeUnload || !mainWindow || mainWindow.isDestroyed()) {
      event.preventDefault();
      return;
    }
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['继续刷新 / 关闭', '留在此页'],
      defaultId: 0,
      cancelId: 1,
      title: '有未保存的编辑',
      message: '当前页面还有尚未保存的记录，确定要继续刷新或关闭窗口吗？',
    });
    if (choice === 0) {
      event.preventDefault();
    }
  });

  // Support F5 refresh naturally on Windows
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F5') {
      event.preventDefault();
      reloadCurrentPage(activeCrmUrl);
    }
  });

  // External links from CRM open safely in OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeHttpUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Never show an unexplained blank white screen when the server is stopped or unreachable
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || !mainWindow || mainWindow.isDestroyed()) return;
    hideAllSocialViews();
    const safeUrl = String(validatedURL || crmUrl).replace(/[<>&"']/g, '');
    const safeErr = String(errorDescription || errorCode).replace(/[<>&"']/g, '');
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>GlobalCRM 桌面端</title><style>
      body{margin:0;font-family:"Segoe UI","Microsoft YaHei",sans-serif;background:#faf8f5;color:#1f2937;display:flex;align-items:center;justify-content:center;min-height:100vh}
      .card{max-width:440px;background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:28px;box-shadow:0 10px 30px rgba(0,0,0,.06);text-align:center}
      h2{margin:0 0 10px;font-size:18px}
      p{margin:0 0 14px;font-size:13px;line-height:1.6;color:#6b7280}
      code{display:inline-block;background:#f3f4f6;padding:3px 8px;border-radius:6px;font-size:12px;color:#111827}
      button{margin-top:8px;background:#111827;color:#fff;border:0;border-radius:10px;padding:9px 20px;font-size:13px;font-weight:600;cursor:pointer}
      button:hover{opacity:.9}
    </style></head><body><div class="card">
      <h2>暂时无法连接到 GlobalCRM 服务</h2>
      <p>目标地址：<code>${safeUrl}</code><br/>原因：${safeErr}</p>
      <p>如果电脑刚刚重启，请确认本机服务已启动，然后点击下方重试。</p>
      <button onclick="location.href='${safeUrl}'">重新连接</button>
    </div></body></html>`;
    void mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  });

  buildAppMenu(crmUrl);
  // Clear only HTTP asset cache for the CRM shell on startup (cookies/sessions stay untouched)
  // so updated web builds take effect immediately without stale bundles.
  void mainWindow.webContents.session.clearCache().finally(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      void mainWindow.loadURL(crmUrl);
    }
  });
}

// IPC: CRM Renderer -> Main
ipcMain.handle('social:mount', (_event, { platform, bounds }) => {
  mountSocialView(platform, bounds);
});

ipcMain.handle('social:bounds', (_event, { bounds }) => {
  if (!activeSocialPlatform) return;
  const view = socialViews.get(activeSocialPlatform);
  if (!view || !bounds) return;
  view.setBounds(clampBoundsToWindow(bounds));
});

ipcMain.handle('social:hide', () => {
  hideAllSocialViews();
});

ipcMain.handle('social:reload', (_event, { platform }) => {
  const view = socialViews.get(platform);
  if (view) view.webContents.reload();
});

ipcMain.handle('social:open-external', (_event, { platform }) => {
  const cfg = SOCIAL_CONFIG[platform];
  if (cfg && isSafeHttpUrl(cfg.url)) {
    void shell.openExternal(cfg.url);
  }
});

ipcMain.handle('social:set-translate', (_event, { enabled }) => {
  translatorSettings = { ...translatorSettings, auto: Boolean(enabled) };
  for (const view of socialViews.values()) {
    view.webContents.send('social:translator-settings', translatorSettings);
  }
});

ipcMain.handle('social:set-translator-settings', (_event, patch) => {
  if (patch && typeof patch === 'object') {
    translatorSettings = {
      auto: typeof patch.auto === 'boolean' ? patch.auto : translatorSettings.auto,
      scope: patch.scope === 'incoming' || patch.scope === 'both' ? patch.scope : translatorSettings.scope,
      live: typeof patch.live === 'boolean' ? patch.live : translatorSettings.live,
      intercept: typeof patch.intercept === 'boolean' ? patch.intercept : translatorSettings.intercept,
      manualLang: typeof patch.manualLang === 'string' && patch.manualLang ? patch.manualLang : translatorSettings.manualLang,
    };
  }
  for (const view of socialViews.values()) {
    view.webContents.send('social:translator-settings', translatorSettings);
  }
});

ipcMain.handle('social:scan-translations', (_event, { platform }) => {
  const view = socialViews.get(platform);
  if (view) view.webContents.send('social:scan-now');
});

ipcMain.handle('social:inject-text', (_event, { platform, text }) => {
  const view = socialViews.get(platform);
  if (!view) {
    return { ok: false, reason: '请先等待社媒页面加载完成' };
  }
  const reqId = randomUUID();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingInjects.delete(reqId);
      resolve({ ok: false, reason: '填入超时，请重试' });
    }, 3500);
    pendingInjects.set(reqId, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
    view.webContents.focus();
    view.webContents.send('social:inject-text-req', { reqId, text });
  });
});

ipcMain.on('social:inject-text-res', (_event, { reqId, result }) => {
  const done = pendingInjects.get(reqId);
  if (done) {
    pendingInjects.delete(reqId);
    done(result);
  }
});

// IPC: Social Preload -> Main -> CRM Renderer
ipcMain.on('social:chat-changed', (_event, payload) => {
  mainWindow?.webContents.send('social:chat-changed', payload);
});

ipcMain.handle('social:translate-req', (_event, { platform, text, sourceLang, targetLang }) => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { translated: null };
  }
  const reqId = randomUUID();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingTranslates.delete(reqId);
      resolve({ translated: null });
    }, 15000);
    pendingTranslates.set(reqId, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
    mainWindow.webContents.send('social:translate-req', {
      reqId,
      platform,
      text: String(text ?? '').slice(0, 2000),
      ...(sourceLang ? { sourceLang: String(sourceLang) } : {}),
      targetLang: targetLang || 'zh',
    });
  });
});

ipcMain.on('social:translate-res', (_event, { reqId, translated, error }) => {
  const done = pendingTranslates.get(reqId);
  if (done) {
    pendingTranslates.delete(reqId);
    done({ translated, error });
  }
});

// Single instance lock so clicking the desktop icon twice focuses the existing window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  async function bootstrapApp() {
    const useStandalone =
      !process.env.CRM_URL &&
      (process.env.GLOBALCRM_STANDALONE === '1' || isStandaloneAvailable(app.isPackaged));

    if (!useStandalone) {
      createMainWindow();
      return;
    }

    createSplashWindow();
    standaloneManager = createStandaloneManager({
      isPackaged: app.isPackaged,
      userDataPath: app.getPath('userData'),
    });

    try {
      standaloneInfo = await standaloneManager.start((msg, pct) => updateSplash(msg, pct));
      createMainWindow(standaloneInfo.url);
    } catch (err) {
      closeSplash();
      const detail = err && err.message ? err.message : String(err);
      dialog.showErrorBox(
        'GlobalCRM 本地服务启动失败',
        `无法启动本机数据库或服务：\n${detail}\n\n数据与日志目录：${standaloneManager.getDataDir()}`,
      );
      await standaloneManager.stop().catch(() => {});
      app.exit(1);
    }
  }

  app.whenReady().then(() => void bootstrapApp());
  app.on('before-quit', (event) => {
    bypassBeforeUnload = true;
    try { activeDownloadAbort?.abort(); } catch { /* ignore */ }
    closeProgressWindow();
    destroyAllSocialViews();
    if (standaloneManager && !isQuittingFinal) {
      event.preventDefault();
      isQuittingFinal = true;
      void standaloneManager.stop().finally(() => {
        app.exit(0);
      });
    }
  });
  app.on('window-all-closed', () => {
    destroyAllSocialViews();
    if (process.platform !== 'darwin') app.quit();
  });
}
