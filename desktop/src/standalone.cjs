'use strict';
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { stageBundlePayloads } = require('./bundle-import.cjs');

const PREFERRED_MONGO_PORT = 27117;
const PREFERRED_HTTP_PORT = 15173;

function resolveResourcesRoot(isPackaged) {
  if (isPackaged) {
    return process.resourcesPath;
  }
  return path.resolve(__dirname, '../stage');
}

function getStandalonePaths(isPackaged) {
  const root = resolveResourcesRoot(isPackaged);
  const unpackedDir = __dirname.includes('app.asar')
    ? __dirname.replace('app.asar', 'app.asar.unpacked')
    : __dirname;
  return {
    root,
    serverDir: path.join(root, 'server'),
    webDir: path.join(root, 'web'),
    mongodExe: path.join(root, 'runtime', 'mongo', 'mongod.exe'),
    pythonExe: path.join(root, 'runtime', 'python', 'python.exe'),
    knowledgeModelDir: path.join(root, 'runtime', 'knowledge', 'model'),
    knowledgeRerankerDir: path.join(root, 'runtime', 'knowledge', 'reranker'),
    mongoHelperScript: path.join(unpackedDir, 'mongo-helper.cjs'),
  };
}

function isStandaloneAvailable(isPackaged) {
  const p = getStandalonePaths(isPackaged);
  return (
    fs.existsSync(p.mongodExe) &&
    fs.existsSync(path.join(p.serverDir, 'dist', 'index.js')) &&
    fs.existsSync(path.join(p.webDir, 'index.html'))
  );
}

function generateStrongPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#%';
  while (true) {
    const bytes = crypto.randomBytes(16);
    let out = 'Gc';
    for (let i = 0; i < 14; i += 1) {
      out += alphabet[bytes[i] % alphabet.length];
    }
    if (
      out.length >= 16 &&
      new Set(out).size >= 13 &&
      /[A-Z]/.test(out) &&
      /[a-z]/.test(out) &&
      /[0-9]/.test(out)
    ) {
      return out;
    }
  }
}

function loadOrCreateSecrets(dataDir) {
  const secretsFile = path.join(dataDir, 'secrets.json');
  try {
    const raw = JSON.parse(fs.readFileSync(secretsFile, 'utf8'));
    if (raw && raw.jwtSecret && raw.mailKey && raw.adminPassword) {
      return { secrets: raw, isFirstRun: !raw.firstRunAcknowledged, secretsFile };
    }
  } catch {
    // First boot — generate fresh per-machine secrets
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const secrets = {
    jwtSecret: crypto.randomBytes(32).toString('hex'),
    mailKey: crypto.randomBytes(32).toString('hex'),
    adminUsername: 'admin',
    adminPassword: generateStrongPassword(),
    createdAt: new Date().toISOString(),
    firstRunAcknowledged: false,
  };
  fs.writeFileSync(secretsFile, JSON.stringify(secrets, null, 2), { encoding: 'utf8', mode: 0o600 });
  return { secrets, isFirstRun: true, secretsFile };
}

function markFirstRunAcknowledged(dataDir) {
  const secretsFile = path.join(dataDir, 'secrets.json');
  try {
    const raw = JSON.parse(fs.readFileSync(secretsFile, 'utf8'));
    raw.firstRunAcknowledged = true;
    fs.writeFileSync(secretsFile, JSON.stringify(raw, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Non-fatal
  }
}

function pickFreePort(preferred) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => {
      const fallback = net.createServer();
      fallback.unref();
      fallback.on('error', reject);
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        fallback.close(() => resolve(port));
      });
    });
    srv.listen(preferred, '127.0.0.1', () => {
      srv.close(() => resolve(preferred));
    });
  });
}

function waitForTcp(port, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect({ host: '127.0.0.1', port });
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() >= deadline) {
          reject(new Error(`Timed out waiting for local TCP port ${port}`));
          return;
        }
        setTimeout(attempt, 250);
      });
    };
    attempt();
  });
}

function runNodeScript(scriptPath, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd: opts.cwd,
      env: {
        ...process.env,
        ...(opts.env || {}),
        ELECTRON_RUN_AS_NODE: '1',
      },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`Process exited with code ${code}: ${(stderr || stdout).slice(-600)}`));
      }
    });
  });
}

async function waitForHealth(httpPort, serverProc, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  const url = `http://127.0.0.1:${httpPort}/api/health`;
  while (Date.now() < deadline) {
    if (serverProc.exitCode !== null) {
      throw new Error(`本地服务提前退出（退出码 ${serverProc.exitCode}）`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (json && json.data && json.data.status === 'ok') {
          return json.data;
        }
      }
    } catch {
      // Still starting
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error('等待本地 GlobalCRM 服务就绪超时');
}

function createStandaloneManager({ isPackaged, userDataPath }) {
  const paths = getStandalonePaths(isPackaged);
  const dataDir = process.env.GLOBALCRM_DATA_DIR || path.join(userDataPath, 'standalone-data');

  let mongodProc = null;
  let serverProc = null;
  let mongoPort = null;
  let httpPort = null;
  let serverLogStream = null;
  let cachedSecrets = null;
  let stopped = false;

  function buildServerEnv(secrets, currentMongoPort, currentHttpPort, uploadsDir, knowledgeIndexDir) {
    const baseUrl = `http://127.0.0.1:${currentHttpPort}`;
    const hasPython = fs.existsSync(paths.pythonExe);
    const hasModels = fs.existsSync(path.join(paths.knowledgeModelDir, 'tokenizer.json'));
    const hasReranker = fs.existsSync(path.join(paths.knowledgeRerankerDir, 'config.json'));
    const envOverrides =
      secrets && secrets.envOverrides && typeof secrets.envOverrides === 'object'
        ? secrets.envOverrides
        : {};

    return {
      baseUrl,
      hasPython,
      hasModels,
      serverEnv: {
        NODE_ENV: 'production',
        APP_ENV: 'production',
        CRM_EDITION: 'self_hosted',
        HOST: '127.0.0.1',
        PORT: String(currentHttpPort),
        MONGODB_URI: `mongodb://127.0.0.1:${currentMongoPort}/cdlm?replicaSet=rs0`,
        JWT_SECRET: secrets.jwtSecret,
        MAIL_CREDENTIAL_ENCRYPTION_KEY: secrets.mailKey,
        ADMIN_USERNAME: secrets.adminUsername || 'admin',
        ADMIN_PASSWORD: secrets.adminPassword,
        ADMIN_DISPLAY_NAME: '管理员',
        COOKIE_SECURE: 'false',
        CORS_ORIGIN: baseUrl,
        CORS_ALLOW_PRIVATE_NETWORK: 'true',
        CORS_LAN_PORTS: String(currentHttpPort),
        TRACKING_BASE_URL: baseUrl,
        PUBLIC_BASE_URL: baseUrl,
        APP_BASE_URL: baseUrl,
        RUN_BACKGROUND_JOBS: 'true',
        MAIL_TRANSPORT: 'mock',
        ...envOverrides,
        UPLOAD_DIR: uploadsDir,
        KNOWLEDGE_INDEX_DIR: knowledgeIndexDir,
        STATIC_WEB_DIR: paths.webDir,
        ENFORCE_PLAN_LIMITS: 'false',
        AI_DAILY_RUN_LIMIT: '1000',
        AI_DAILY_TOKEN_LIMIT: '5000000',
        AI_ALLOWED_INTERNAL_ORIGINS: 'http://127.0.0.1:7863,http://localhost:7863',
        ...(hasPython ? {
          KNOWLEDGE_PYTHON: paths.pythonExe,
          KNOWLEDGE_EMBEDDING_PYTHON: paths.pythonExe,
        } : {}),
        ...(hasModels ? {
          KNOWLEDGE_TOKENIZER_DIR: paths.knowledgeModelDir,
          KNOWLEDGE_MODEL_DIR: paths.knowledgeModelDir,
        } : {}),
        ...(hasReranker ? {
          KNOWLEDGE_RERANKER_DIR: paths.knowledgeRerankerDir,
        } : {}),
      },
    };
  }

  async function start(onProgress = () => {}, options = {}) {
    stopped = false;
    const mongoDataDir = path.join(dataDir, 'mongo');
    const uploadsDir = path.join(dataDir, 'uploads');
    const knowledgeIndexDir = path.join(dataDir, 'knowledge-index');
    const logsDir = path.join(dataDir, 'logs');
    for (const dir of [dataDir, mongoDataDir, uploadsDir, knowledgeIndexDir, logsDir]) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const { secrets, isFirstRun } = loadOrCreateSecrets(dataDir);
    cachedSecrets = secrets;

    mongoPort = await pickFreePort(PREFERRED_MONGO_PORT);
    httpPort = await pickFreePort(PREFERRED_HTTP_PORT);

    // 1. Start local portable MongoDB with single-node replica set rs0
    onProgress('正在启动本机数据库…', 20);
    const mongoLogFile = path.join(logsDir, 'mongod.log');
    mongodProc = spawn(
      paths.mongodExe,
      [
        '--dbpath', mongoDataDir,
        '--bind_ip', '127.0.0.1',
        '--port', String(mongoPort),
        '--replSet', 'rs0',
        '--logpath', mongoLogFile,
        '--logappend',
      ],
      {
        cwd: dataDir,
        windowsHide: true,
        stdio: 'ignore',
      },
    );

    await waitForTcp(mongoPort, 30_000);

    onProgress('正在初始化本机数据库副本集…', 38);
    const nodePath = path.join(paths.serverDir, 'node_modules');
    await runNodeScript(paths.mongoHelperScript, ['init-rs', String(mongoPort)], {
      cwd: paths.serverDir,
      env: { NODE_PATH: nodePath },
    });

    // Optional: restore BSON dump into local MongoDB before migrations & app boot
    let restoreStats = null;
    if (options && options.restoreCdlmDir) {
      onProgress('正在导入业务数据库与索引…', 52);
      const restoreOut = await runNodeScript(
        paths.mongoHelperScript,
        ['restore-bson', String(mongoPort), options.restoreCdlmDir],
        {
          cwd: paths.serverDir,
          env: { NODE_PATH: nodePath },
        },
      );
      try {
        const lastLine = restoreOut.stdout.trim().split(/\r?\n/).pop();
        restoreStats = lastLine ? JSON.parse(lastLine) : null;
      } catch {
        restoreStats = null;
      }
    }

    const { baseUrl, hasPython, hasModels, serverEnv } = buildServerEnv(
      secrets,
      mongoPort,
      httpPort,
      uploadsDir,
      knowledgeIndexDir,
    );

    // 2. Run schema migrations idempotently
    onProgress('正在检查并升级数据结构…', 68);
    await runNodeScript(path.join(paths.serverDir, 'dist', 'scripts', 'migrate.js'), [], {
      cwd: paths.serverDir,
      env: serverEnv,
    });

    // 3. Start CRM Server + Background Worker + Static Web UI
    onProgress('正在启动 GlobalCRM 本地服务与知识库引擎…', 84);
    const serverLogPath = path.join(logsDir, 'server.log');
    serverLogStream = fs.createWriteStream(serverLogPath, { flags: 'a' });
    serverProc = spawn(
      process.execPath,
      [path.join(paths.serverDir, 'dist', 'index.js')],
      {
        cwd: paths.serverDir,
        env: {
          ...process.env,
          ...serverEnv,
          ELECTRON_RUN_AS_NODE: '1',
        },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    serverProc.stdout.pipe(serverLogStream);
    serverProc.stderr.pipe(serverLogStream);

    const health = await waitForHealth(httpPort, serverProc, 60_000);
    onProgress('启动完成，正在进入工作台…', 100);

    return {
      url: baseUrl,
      httpPort,
      mongoPort,
      dataDir,
      health,
      isFirstRun,
      adminUsername: secrets.adminUsername || 'admin',
      adminPassword: secrets.adminPassword,
      importedBundle: secrets.importedBundle || null,
      knowledgeReady: Boolean(hasPython && hasModels),
      restoreStats,
    };
  }

  function moveIfExists(src, dst) {
    if (!fs.existsSync(src)) return false;
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(src, dst);
    return true;
  }

  /**
   * Atomically imports a validated business bundle into standalone-data/:
   * 1. Extracts verified tarballs into a temp staging dir.
   * 2. Stops local server & mongod cleanly.
   * 3. Moves existing mongo/uploads/knowledge-index/secrets.json into backups/pre-import-<ts>/.
   * 4. Places staged uploads/knowledge-index + bundle secrets.json, boots fresh mongod,
   *    restores BSON + indexes, runs migrations, and verifies /api/health.
   * 5. On any failure after swap, rolls back cleanly to the backup snapshot.
   */
  async function importBundle(inspected, onProgress = () => {}) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const stageDir = path.join(dataDir, `.import-stage-${stamp}`);
    const backupDir = path.join(dataDir, 'backups', `pre-import-${stamp}`);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(stageDir, { recursive: true });

    let swapped = false;
    const movedItems = [];

    try {
      onProgress('正在解压并准备业务数据包…', 12);
      const staged = await stageBundlePayloads(inspected.bundleDir, inspected.manifest, stageDir);

      onProgress('正在安全停止本机旧服务…', 24);
      await stop();

      onProgress('正在备份当前本机数据…', 32);
      fs.mkdirSync(backupDir, { recursive: true });
      for (const name of ['mongo', 'uploads', 'knowledge-index', 'secrets.json']) {
        const src = path.join(dataDir, name);
        const dst = path.join(backupDir, name);
        if (moveIfExists(src, dst)) {
          movedItems.push(name);
        }
      }
      swapped = true;

      // Place fresh directories and staged files
      fs.mkdirSync(path.join(dataDir, 'mongo'), { recursive: true });
      fs.renameSync(staged.uploadsDir, path.join(dataDir, 'uploads'));
      fs.renameSync(staged.knowledgeIndexDir, path.join(dataDir, 'knowledge-index'));

      const cfg = inspected.bundleConfig;
      const safeAdminPass =
        cfg.adminPassword &&
        cfg.adminPassword.length >= 16 &&
        cfg.adminPassword !== cfg.jwtSecret &&
        cfg.adminPassword !== cfg.mailKey
          ? cfg.adminPassword
          : generateStrongPassword();

      const nextSecrets = {
        jwtSecret: cfg.jwtSecret,
        mailKey: cfg.mailKey,
        adminUsername: cfg.adminUsername || 'admin',
        adminPassword: safeAdminPass,
        envOverrides: cfg.envOverrides || {},
        importedBundle: {
          bundleKey: inspected.manifest.bundleKey,
          projectName: inspected.manifest.project.name,
          projectCode: inspected.manifest.project.code,
          keptUsers: inspected.manifest.keptUsers || [],
          importedAt: new Date().toISOString(),
          backupDir,
        },
        createdAt: new Date().toISOString(),
        firstRunAcknowledged: true,
      };
      fs.writeFileSync(
        path.join(dataDir, 'secrets.json'),
        JSON.stringify(nextSecrets, null, 2),
        { encoding: 'utf8', mode: 0o600 },
      );

      // Start fresh mongod, restore BSON + indexes, migrate, and boot CRM server
      const info = await start(
        (msg, pct) => {
          const scaled = Math.min(99, 36 + Math.round((pct || 0) * 0.63));
          onProgress(msg, scaled);
        },
        { restoreCdlmDir: staged.cdlmDir },
      );

      onProgress('业务数据包导入完成！', 100);
      return {
        ...info,
        backupDir,
        semanticRestored: staged.semanticRestored,
      };
    } catch (err) {
      if (swapped) {
        onProgress('导入失败，正在自动回滚至原数据…', 80);
        await stop().catch(() => {});
        for (const name of ['mongo', 'uploads', 'knowledge-index', 'secrets.json']) {
          try {
            fs.rmSync(path.join(dataDir, name), { recursive: true, force: true });
          } catch {
            // Ignore cleanup failure during rollback
          }
        }
        for (const name of movedItems) {
          try {
            moveIfExists(path.join(backupDir, name), path.join(dataDir, name));
          } catch {
            // Best-effort restore
          }
        }
        await start(() => {}).catch(() => {});
      }
      throw err;
    } finally {
      try {
        fs.rmSync(stageDir, { recursive: true, force: true });
      } catch {
        // Non-fatal
      }
    }
  }

  async function stop() {
    if (stopped) return;
    stopped = true;

    if (serverProc && serverProc.exitCode === null) {
      const proc = serverProc;
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try { proc.kill('SIGKILL'); } catch { /* ignore */ }
          resolve();
        }, 4000);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        try { proc.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
      });
    }
    serverProc = null;

    if (serverLogStream) {
      try { serverLogStream.end(); } catch { /* ignore */ }
      serverLogStream = null;
    }

    if (mongodProc && mongodProc.exitCode === null && mongoPort) {
      const mProc = mongodProc;
      const nodePath = path.join(paths.serverDir, 'node_modules');
      try {
        await runNodeScript(paths.mongoHelperScript, ['shutdown', String(mongoPort)], {
          cwd: paths.serverDir,
          env: { NODE_PATH: nodePath },
        });
      } catch {
        // Fallback kill below
      }
      await new Promise((resolve) => {
        if (mProc.exitCode !== null) return resolve();
        const timer = setTimeout(() => {
          try { mProc.kill('SIGKILL'); } catch { /* ignore */ }
          resolve();
        }, 4500);
        mProc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    mongodProc = null;
  }

  return {
    start,
    stop,
    importBundle,
    getDataDir: () => dataDir,
    getCredentials: () =>
      cachedSecrets
        ? { username: cachedSecrets.adminUsername || 'admin', password: cachedSecrets.adminPassword }
        : null,
    getImportedBundleInfo: () => (cachedSecrets && cachedSecrets.importedBundle) || null,
    acknowledgeFirstRun: () => markFirstRunAcknowledged(dataDir),
  };
}

module.exports = {
  isStandaloneAvailable,
  createStandaloneManager,
  getStandalonePaths,
};
