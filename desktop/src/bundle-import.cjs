'use strict';
/**
 * Validates and stages a single-business GlobalCRM export bundle (created by
 * scripts/export-project-bundles.cjs) for 1-click import into the Windows
 * standalone desktop runtime.
 *
 * Security invariants:
 * - Verifies SHA-256 checksums for every file listed in bundle-manifest.json
 *   before touching live data.
 * - Rejects archive entries that attempt path traversal outside staging dir.
 * - Never logs secrets, passwords, or customer PII.
 */
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SAFE_MAIL_ENV_KEYS = [
  'MAIL_TRANSPORT',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_REQUIRE_TLS',
  'IMAP_ENABLED',
  'DEFAULT_ORGANIZATION_NAME',
  'DEFAULT_ORGANIZATION_SLUG',
];

function parseEnvText(text) {
  const env = {};
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1);
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function resolveTarExe() {
  if (process.platform === 'win32') {
    const sysTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    if (fs.existsSync(sysTar)) return sysTar;
  }
  return 'tar';
}

function runTar(args) {
  return new Promise((resolve, reject) => {
    execFile(resolveTarExe(), args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const msg = (stderr || stdout || err.message || 'tar failed').trim().slice(-400);
        reject(new Error(`解压数据包失败：${msg}`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

async function listArchiveEntries(archivePath) {
  const { stdout } = await runTar(['-tf', archivePath]);
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function assertSafeArchiveEntries(entries) {
  for (const raw of entries) {
    const normalized = raw.replace(/\\/g, '/');
    if (
      normalized.startsWith('/') ||
      /^[a-zA-Z]:/.test(normalized) ||
      normalized.split('/').includes('..')
    ) {
      throw new Error(`数据包包含非法路径，已拒绝导入：${raw}`);
    }
  }
}

async function safeExtractArchive(archivePath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = await listArchiveEntries(archivePath);
  assertSafeArchiveEntries(entries);
  await runTar(['-xf', archivePath, '-C', destDir]);
}

function findBundleRoot(dirPath) {
  if (fs.existsSync(path.join(dirPath, 'bundle-manifest.json'))) {
    return dirPath;
  }
  const entries = fs.readdirSync(dirPath, { withFileTypes: true }).filter((e) => e.isDirectory());
  for (const entry of entries) {
    const nested = path.join(dirPath, entry.name);
    if (fs.existsSync(path.join(nested, 'bundle-manifest.json'))) {
      return nested;
    }
  }
  return null;
}

/**
 * Validates a user-selected bundle folder OR archive (.zip / .tar.gz / .tgz)
 * without modifying any live standalone data.
 */
async function inspectBundleSource(sourcePath) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error('未找到所选的业务数据包路径。');
  }

  const stat = fs.statSync(sourcePath);
  let bundleDir = null;
  let tempExtractDir = null;

  try {
    if (stat.isDirectory()) {
      bundleDir = findBundleRoot(sourcePath);
      if (!bundleDir) {
        throw new Error('所选文件夹中未找到 bundle-manifest.json，请确认选择了正确的业务数据包目录（如 genesis 文件夹）。');
      }
    } else if (stat.isFile()) {
      const lower = sourcePath.toLowerCase();
      if (!lower.endsWith('.zip') && !lower.endsWith('.tar.gz') && !lower.endsWith('.tgz')) {
        throw new Error('仅支持业务数据包文件夹，或 .zip / .tar.gz / .tgz 格式的业务数据包压缩文件。');
      }
      tempExtractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'globalcrm-bundle-inspect-'));
      await safeExtractArchive(sourcePath, tempExtractDir);
      bundleDir = findBundleRoot(tempExtractDir);
      if (!bundleDir) {
        throw new Error('压缩包内未找到 bundle-manifest.json，不是有效的 GlobalCRM 业务数据包。');
      }
    } else {
      throw new Error('无法识别所选路径。');
    }

    const manifestPath = path.join(bundleDir, 'bundle-manifest.json');
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      throw new Error('bundle-manifest.json 格式损坏，无法读取。');
    }

    if (!manifest || manifest.schemaVersion !== 1 || !manifest.project || !manifest.files) {
      throw new Error('不支持的业务数据包版本或清单结构不完整。');
    }

    const requiredFiles = ['.env.production', 'mongo-dump.tar.gz', 'uploads.tar.gz'];
    for (const reqFile of requiredFiles) {
      if (!manifest.files[reqFile]) {
        throw new Error(`数据包清单缺少必需文件声明：${reqFile}`);
      }
    }

    // Verify SHA-256 integrity of every file listed in manifest.files
    for (const [relName, meta] of Object.entries(manifest.files)) {
      if (path.basename(relName) !== relName || relName.includes('..')) {
        throw new Error(`数据包清单包含非法文件名：${relName}`);
      }
      const fullPath = path.join(bundleDir, relName);
      if (!fs.existsSync(fullPath)) {
        throw new Error(`数据包缺少文件：${relName}`);
      }
      const actualSha = await sha256File(fullPath);
      if (meta && meta.sha256 && actualSha.toLowerCase() !== String(meta.sha256).toLowerCase()) {
        throw new Error(`文件完整性校验失败（SHA-256 不匹配）：${relName}。请重新拷贝完整数据包。`);
      }
    }

    // Parse .env.production for re-encrypted credentials key and mail settings
    const envRaw = fs.readFileSync(path.join(bundleDir, '.env.production'), 'utf8');
    const parsedEnv = parseEnvText(envRaw);
    const jwtSecret = parsedEnv.JWT_SECRET || '';
    const mailKey = parsedEnv.MAIL_CREDENTIAL_ENCRYPTION_KEY || '';
    if (jwtSecret.length < 24 || mailKey.length < 24) {
      throw new Error('数据包 .env.production 缺少有效的加密密钥，无法解密导入的邮箱与 AI 配置。');
    }
    if (jwtSecret === mailKey) {
      throw new Error('数据包密钥配置异常（JWT 与凭证加密密钥不能相同）。');
    }

    const envOverrides = {};
    for (const key of SAFE_MAIL_ENV_KEYS) {
      if (typeof parsedEnv[key] === 'string' && parsedEnv[key].length > 0) {
        envOverrides[key] = parsedEnv[key];
      }
    }

    return {
      bundleDir,
      tempExtractDir,
      manifest,
      bundleConfig: {
        jwtSecret,
        mailKey,
        adminUsername: parsedEnv.ADMIN_USERNAME || 'admin',
        adminPassword: parsedEnv.ADMIN_PASSWORD || '',
        envOverrides,
      },
      cleanup() {
        if (tempExtractDir) {
          try {
            fs.rmSync(tempExtractDir, { recursive: true, force: true });
          } catch {
            // Non-fatal
          }
        }
      },
    };
  } catch (err) {
    if (tempExtractDir) {
      try {
        fs.rmSync(tempExtractDir, { recursive: true, force: true });
      } catch {
        // Ignore
      }
    }
    throw err;
  }
}

/**
 * Extracts verified bundle tarballs into an isolated staging directory ready
 * to be swapped into standalone-data/.
 */
async function stageBundlePayloads(bundleDir, manifest, stageDir) {
  const mongoDumpRoot = path.join(stageDir, 'mongo-dump');
  const uploadsDir = path.join(stageDir, 'uploads');
  const knowledgeIndexDir = path.join(stageDir, 'knowledge-index');
  fs.mkdirSync(mongoDumpRoot, { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(knowledgeIndexDir, { recursive: true });

  await safeExtractArchive(path.join(bundleDir, 'mongo-dump.tar.gz'), mongoDumpRoot);
  const cdlmDir = path.join(mongoDumpRoot, 'cdlm');
  if (!fs.existsSync(path.join(cdlmDir, 'projects.bson')) || !fs.existsSync(path.join(cdlmDir, 'users.bson'))) {
    throw new Error('数据库备份中缺少核心项目或用户集合（projects.bson / users.bson），已中止导入。');
  }

  await safeExtractArchive(path.join(bundleDir, 'uploads.tar.gz'), uploadsDir);

  const knowledgeArchive = path.join(bundleDir, 'knowledge-index.tar.gz');
  let semanticRestored = false;
  if (fs.existsSync(knowledgeArchive) && manifest.files && manifest.files['knowledge-index.tar.gz']) {
    await safeExtractArchive(knowledgeArchive, knowledgeIndexDir);
    semanticRestored = fs.existsSync(path.join(knowledgeIndexDir, 'semantic.sqlite3'));
  }

  return {
    cdlmDir,
    uploadsDir,
    knowledgeIndexDir,
    semanticRestored,
  };
}

module.exports = {
  inspectBundleSource,
  stageBundlePayloads,
  parseEnvText,
  sha256File,
};
