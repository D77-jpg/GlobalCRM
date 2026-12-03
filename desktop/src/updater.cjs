'use strict';
/**
 * Lightweight GitHub Releases updater for GlobalCRM Windows standalone desktop.
 *
 * Design notes:
 * - Uses Electron's net.fetch when running inside Electron main process so
 *   Windows system proxy / Clash / corporate proxies work out of the box.
 * - Verifies HTTPS GitHub download hosts and SHA-256 checksums (from GitHub
 *   Release asset.digest, <installer>.sha256, or SHA256SUMS.txt) before
 *   launching the installer.
 * - Never touches %APPDATA%\GlobalCRM\standalone-data\ or social sessions.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_UPDATE_REPO = 'D77-jpg/GlobalCRM';
const ALLOWED_GITHUB_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

function parseSemver(raw) {
  const cleaned = String(raw || '').trim().replace(/^v/i, '');
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(cleaned);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] || '',
    normalized: `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}${m[4] ? `-${m[4]}` : ''}`,
  };
}

function compareSemver(aRaw, bRaw) {
  const a = parseSemver(aRaw);
  const b = parseSemver(bRaw);
  if (!a || !b) return 0;
  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
  if (!a.prerelease && b.prerelease) return 1;
  if (a.prerelease && !b.prerelease) return -1;
  if (a.prerelease === b.prerelease) return 0;
  return a.prerelease > b.prerelease ? 1 : -1;
}

function isAllowedDownloadUrl(rawUrl, allowLoopback = false) {
  try {
    const u = new URL(rawUrl);
    if (allowLoopback && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) {
      return u.protocol === 'http:' || u.protocol === 'https:';
    }
    if (u.protocol !== 'https:') return false;
    return ALLOWED_GITHUB_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function extractSha256FromText(text, targetAssetName) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const match = /^([a-fA-F0-9]{64})(?:\s+\*?(.+))?$/.exec(line);
    if (!match) continue;
    const digest = match[1].toLowerCase();
    const name = (match[2] || '').trim();
    if (!name || !targetAssetName || path.basename(name).toLowerCase() === targetAssetName.toLowerCase()) {
      return digest;
    }
  }
  return null;
}

function extractDigestField(asset) {
  if (!asset || typeof asset.digest !== 'string') return null;
  const m = /^sha256:([a-fA-F0-9]{64})$/i.exec(asset.digest.trim());
  return m ? m[1].toLowerCase() : null;
}

function pickInstallerAsset(assets) {
  if (!Array.isArray(assets)) return null;
  const preferred = assets.find(
    (a) =>
      a &&
      typeof a.name === 'string' &&
      /^GlobalCRM-Standalone-Setup-.*-x64\.exe$/i.test(a.name),
  );
  if (preferred) return preferred;
  return (
    assets.find(
      (a) =>
        a &&
        typeof a.name === 'string' &&
        a.name.toLowerCase().endsWith('.exe') &&
        !a.name.toLowerCase().endsWith('.blockmap'),
    ) || null
  );
}

async function resolveExpectedSha256(assets, installerAsset, fetchFn, headers, allowLoopback) {
  const directDigest = extractDigestField(installerAsset);
  if (directDigest) return directDigest;

  if (!Array.isArray(assets)) return null;
  const exactShaAsset = assets.find(
    (a) =>
      a &&
      typeof a.name === 'string' &&
      a.name.toLowerCase() === `${installerAsset.name.toLowerCase()}.sha256`,
  );
  const sumsAsset = assets.find(
    (a) =>
      a &&
      typeof a.name === 'string' &&
      /^sha256sums(\.txt)?$/i.test(a.name),
  );
  const candidate = exactShaAsset || sumsAsset;
  if (!candidate || !candidate.browser_download_url) return null;
  if (!isAllowedDownloadUrl(candidate.browser_download_url, allowLoopback)) return null;

  try {
    const res = await fetchFn(candidate.browser_download_url, { headers });
    if (!res.ok) return null;
    const text = await res.text();
    return extractSha256FromText(text, installerAsset.name);
  } catch {
    return null;
  }
}

async function checkForUpdates({
  currentVersion,
  repo = process.env.GLOBALCRM_UPDATE_REPO || DEFAULT_UPDATE_REPO,
  apiBaseUrl = process.env.GLOBALCRM_UPDATE_API_BASE || 'https://api.github.com',
  fetchFn = globalThis.fetch,
} = {}) {
  const safeRepo = String(repo || DEFAULT_UPDATE_REPO).trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(safeRepo)) {
    throw new Error(`无效的更新仓库地址：${safeRepo}`);
  }
  const allowLoopback = apiBaseUrl.startsWith('http://127.0.0.1') || apiBaseUrl.startsWith('http://localhost');
  const url = `${apiBaseUrl.replace(/\/+$/, '')}/repos/${safeRepo}/releases/latest`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `GlobalCRM-Desktop/${currentVersion || '3.1.0'}`,
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let res;
  try {
    res = await fetchFn(url, { headers, signal: controller.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('连接 GitHub 检查更新超时，请稍后重试。');
    }
    throw new Error(`无法连接 GitHub 检查更新：${err && err.message ? err.message : String(err)}`);
  } finally {
    clearTimeout(timeout);
  }

  if (res.status === 404) {
    return {
      status: 'up-to-date',
      currentVersion,
      latestVersion: currentVersion,
      reason: 'no-release',
      asset: null,
    };
  }
  if (res.status === 403 || res.status === 429) {
    throw new Error('GitHub 接口请求过于频繁，请几分钟后再试。');
  }
  if (!res.ok) {
    throw new Error(`检查更新失败（HTTP ${res.status}）。`);
  }

  const release = await res.json();
  const latestParsed = parseSemver(release.tag_name || release.name);
  if (!latestParsed) {
    throw new Error(`无法识别发布版本号：${release.tag_name || '(空)'}`);
  }

  const latestVersion = latestParsed.normalized;
  const cmp = compareSemver(latestVersion, currentVersion);
  const installerAsset = pickInstallerAsset(release.assets);

  if (cmp <= 0) {
    return {
      status: 'up-to-date',
      currentVersion,
      latestVersion,
      releaseUrl: release.html_url || `https://github.com/${safeRepo}/releases`,
      asset: null,
    };
  }

  if (!installerAsset || !installerAsset.browser_download_url) {
    return {
      status: 'no-installer-asset',
      currentVersion,
      latestVersion,
      releaseName: release.name || `v${latestVersion}`,
      releaseNotes: String(release.body || '').trim(),
      releaseUrl: release.html_url || `https://github.com/${safeRepo}/releases`,
      publishedAt: release.published_at || '',
      asset: null,
    };
  }

  if (!isAllowedDownloadUrl(installerAsset.browser_download_url, allowLoopback)) {
    throw new Error('检测到不受信任的更新下载地址，已自动拦截。');
  }

  const expectedSha256 = await resolveExpectedSha256(
    release.assets,
    installerAsset,
    fetchFn,
    headers,
    allowLoopback,
  );

  return {
    status: 'update-available',
    currentVersion,
    latestVersion,
    releaseName: release.name || `v${latestVersion}`,
    releaseNotes: String(release.body || '').trim(),
    releaseUrl: release.html_url || `https://github.com/${safeRepo}/releases`,
    publishedAt: release.published_at || '',
    asset: {
      name: installerAsset.name,
      size: Number(installerAsset.size) || 0,
      downloadUrl: installerAsset.browser_download_url,
      expectedSha256,
    },
  };
}

async function downloadInstaller({
  downloadUrl,
  fileName,
  expectedSize = 0,
  expectedSha256 = null,
  destDir,
  signal,
  onProgress = () => {},
  fetchFn = globalThis.fetch,
  allowLoopback = false,
}) {
  if (!isAllowedDownloadUrl(downloadUrl, allowLoopback)) {
    throw new Error('更新下载地址不在受信任的 GitHub 域名范围内。');
  }

  const safeName = path.basename(String(fileName || 'GlobalCRM-Update-Setup.exe')).replace(/[^A-Za-z0-9._-]/g, '_');
  if (!safeName.toLowerCase().endsWith('.exe')) {
    throw new Error('更新文件不是有效的 Windows 安装程序（.exe）。');
  }

  fs.mkdirSync(destDir, { recursive: true });
  const finalPath = path.join(destDir, safeName);
  const partPath = `${finalPath}.part`;

  const res = await fetchFn(downloadUrl, {
    headers: { 'User-Agent': 'GlobalCRM-Desktop-Updater' },
    redirect: 'follow',
    signal,
  });

  if (!res.ok) {
    throw new Error(`下载更新失败（HTTP ${res.status}）。`);
  }
  if (res.url && !isAllowedDownloadUrl(res.url, allowLoopback)) {
    throw new Error('下载跳转到了不受信任的域名，已中止更新。');
  }
  if (!res.body) {
    throw new Error('下载响应流为空，无法保存安装包。');
  }

  const headerLen = Number(res.headers.get('content-length') || 0);
  const totalBytes = headerLen > 0 ? headerLen : expectedSize;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(partPath);

  let receivedBytes = 0;
  const startedAt = Date.now();
  let lastEmitAt = 0;

  try {
    const reader = res.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const buf = Buffer.from(value);
      hash.update(buf);
      receivedBytes += buf.length;
      if (!out.write(buf)) {
        await new Promise((resolve) => out.once('drain', resolve));
      }
      const now = Date.now();
      if (now - lastEmitAt >= 150) {
        lastEmitAt = now;
        const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
        const percent = totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 0;
        onProgress({
          receivedBytes,
          totalBytes,
          percent,
          bytesPerSec: Math.round(receivedBytes / elapsedSec),
        });
      }
    }

    await new Promise((resolve, reject) => {
      out.on('error', reject);
      out.end(resolve);
    });

    if (receivedBytes === 0) {
      throw new Error('下载的安装包为空文件。');
    }
    if (expectedSize > 0 && receivedBytes !== expectedSize) {
      throw new Error(`安装包大小校验失败（期望 ${expectedSize} 字节，实际 ${receivedBytes} 字节）。`);
    }

    const actualSha256 = hash.digest('hex');
    if (expectedSha256 && actualSha256.toLowerCase() !== String(expectedSha256).toLowerCase()) {
      throw new Error('安装包 SHA-256 完整性校验失败，文件可能已损坏，已自动取消安装。');
    }

    if (fs.existsSync(finalPath)) {
      fs.rmSync(finalPath, { force: true });
    }
    fs.renameSync(partPath, finalPath);

    onProgress({
      receivedBytes,
      totalBytes: totalBytes || receivedBytes,
      percent: 100,
      bytesPerSec: 0,
    });

    return {
      filePath: finalPath,
      sha256: actualSha256,
      sizeBytes: receivedBytes,
    };
  } catch (err) {
    try { out.destroy(); } catch { /* ignore */ }
    try { fs.rmSync(partPath, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}

module.exports = {
  DEFAULT_UPDATE_REPO,
  parseSemver,
  compareSemver,
  isAllowedDownloadUrl,
  extractSha256FromText,
  checkForUpdates,
  downloadInstaller,
};
