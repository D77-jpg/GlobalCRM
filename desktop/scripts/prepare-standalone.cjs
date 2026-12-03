'use strict';
/**
 * Stages the full self-contained Windows standalone runtime into desktop/stage/:
 *   stage/server/   - built server/dist + production node_modules + parsers/ + semantic/
 *   stage/web/      - built web/dist
 *   stage/runtime/
 *     mongo/mongod.exe
 *     python/       - portable Astral CPython 3.12 + pinned parser & semantic packages
 *     knowledge/
 *       model/      - pinned multilingual ONNX embedding model + tokenizer
 *       reranker/   - pinned cross-encoder ONNX reranker + tokenizer
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '../..');
const desktopDir = path.resolve(__dirname, '..');
const serverDir = path.join(repoRoot, 'server');
const webDir = path.join(repoRoot, 'web');
const stageDir = path.join(desktopDir, 'stage');

function log(msg) {
  console.log(`[prepare-standalone] ${msg}`);
}

function run(cmd, args, opts = {}) {
  log(`$ ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd),
    ...opts,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

function copyDir(src, dst, filterFn) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (filterFn && !filterFn(srcPath, entry)) continue;
    if (entry.isDirectory()) {
      copyDir(srcPath, dstPath, filterFn);
    } else if (entry.isSymbolicLink()) {
      const real = fs.realpathSync(srcPath);
      if (fs.statSync(real).isDirectory()) copyDir(real, dstPath, filterFn);
      else fs.copyFileSync(real, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function prunePythonDir(dir) {
  let removed = 0;
  function walk(cur) {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        if (
          entry.name === '__pycache__' ||
          entry.name === 'tests' ||
          entry.name === 'test' ||
          entry.name === 'idlelib' ||
          entry.name === 'tkinter' ||
          entry.name === 'turtledemo'
        ) {
          // Keep onnxruntime/tools or site-packages/test only if needed; safe to prune stdlib test/tkinter/idlelib & __pycache__
          if (
            entry.name === '__pycache__' ||
            full.includes(`${path.sep}Lib${path.sep}${entry.name}`) ||
            full.endsWith(`${path.sep}tests`)
          ) {
            fs.rmSync(full, { recursive: true, force: true });
            removed += 1;
            continue;
          }
        }
        walk(full);
      } else if (entry.name.endsWith('.pyc') || entry.name.endsWith('.pyo')) {
        fs.rmSync(full, { force: true });
        removed += 1;
      }
    }
  }
  walk(dir);
  log(`Pruned ${removed} Python cache/test items.`);
}

function findMongodExe() {
  const candidates = [
    process.env.MONGOD_EXE,
    'C:\\Program Files\\MongoDB\\Server\\8.3\\bin\\mongod.exe',
    'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe',
    'C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('mongod.exe not found; set MONGOD_EXE or install MongoDB Server.');
}

function findPortablePython312() {
  const candidates = [
    process.env.PORTABLE_PYTHON_312_DIR,
    path.join(process.env.APPDATA || '', 'uv', 'python', 'cpython-3.12.13-windows-x86_64-none'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'python.exe'))) return c;
  }
  const uvPyDir = path.join(process.env.APPDATA || '', 'uv', 'python');
  if (fs.existsSync(uvPyDir)) {
    for (const name of fs.readdirSync(uvPyDir)) {
      if (name.startsWith('cpython-3.12') && name.includes('windows')) {
        const full = path.join(uvPyDir, name);
        if (fs.existsSync(path.join(full, 'python.exe'))) return full;
      }
    }
  }
  throw new Error('Portable CPython 3.12 not found; set PORTABLE_PYTHON_312_DIR.');
}

function main() {
  const skipBuild = process.argv.includes('--skip-build');
  const skipPython = process.argv.includes('--skip-python');
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

  if (!skipBuild) {
    log('1/6 Building server and web...');
    run(npmCmd, ['run', 'build'], { cwd: repoRoot });
  }

  fs.mkdirSync(stageDir, { recursive: true });

  // 2. Stage server (dist + prod node_modules + parsers + semantic)
  log('2/6 Staging server production runtime...');
  const stageServer = path.join(stageDir, 'server');
  fs.mkdirSync(stageServer, { recursive: true });
  fs.rmSync(path.join(stageServer, 'dist'), { recursive: true, force: true });
  copyDir(path.join(serverDir, 'dist'), path.join(stageServer, 'dist'));
  fs.copyFileSync(path.join(serverDir, 'package.json'), path.join(stageServer, 'package.json'));
  fs.copyFileSync(path.join(serverDir, 'package-lock.json'), path.join(stageServer, 'package-lock.json'));

  const skipPyCache = (_p, e) => e.name !== '__pycache__' && !e.name.endsWith('.pyc');
  fs.rmSync(path.join(stageServer, 'parsers'), { recursive: true, force: true });
  copyDir(path.join(serverDir, 'parsers'), path.join(stageServer, 'parsers'), skipPyCache);
  fs.rmSync(path.join(stageServer, 'semantic'), { recursive: true, force: true });
  copyDir(path.join(serverDir, 'semantic'), path.join(stageServer, 'semantic'), skipPyCache);

  const stagePkgHashFile = path.join(stageServer, '.prod-deps-installed');
  const lockSig = fs.statSync(path.join(serverDir, 'package-lock.json')).size + ':' + fs.statSync(path.join(serverDir, 'package.json')).size;
  const needNpmCi =
    !fs.existsSync(path.join(stageServer, 'node_modules')) ||
    !fs.existsSync(stagePkgHashFile) ||
    fs.readFileSync(stagePkgHashFile, 'utf8').trim() !== lockSig;
  if (needNpmCi) {
    run(npmCmd, ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: stageServer });
    fs.writeFileSync(stagePkgHashFile, lockSig, 'utf8');
  } else {
    log('Reusing staged server production node_modules.');
  }

  // 3. Stage web
  log('3/6 Staging web/dist...');
  const stageWeb = path.join(stageDir, 'web');
  fs.rmSync(stageWeb, { recursive: true, force: true });
  copyDir(path.join(webDir, 'dist'), stageWeb);

  // 4. Stage MongoDB binary
  log('4/6 Staging portable mongod.exe...');
  const mongodSrc = findMongodExe();
  const stageMongoDir = path.join(stageDir, 'runtime', 'mongo');
  fs.mkdirSync(stageMongoDir, { recursive: true });
  const mongodDst = path.join(stageMongoDir, 'mongod.exe');
  if (!fs.existsSync(mongodDst) || fs.statSync(mongodDst).size !== fs.statSync(mongodSrc).size) {
    fs.copyFileSync(mongodSrc, mongodDst);
  } else {
    log('Reusing staged mongod.exe.');
  }

  // 5. Stage ONNX knowledge models + tokenizer
  log('5/6 Staging ONNX embedding & reranker models...');
  const stageKnowledge = path.join(stageDir, 'runtime', 'knowledge');
  const stageModel = path.join(stageKnowledge, 'model');
  const stageReranker = path.join(stageKnowledge, 'reranker');
  fs.mkdirSync(stageKnowledge, { recursive: true });
  if (!fs.existsSync(path.join(stageModel, 'onnx', 'model_quint8_avx2.onnx'))) {
    log('Copying /opt/knowledge/model from local Docker runtime container...');
    run('docker', ['cp', 'globalcrm-server-1:/opt/knowledge/model', stageKnowledge]);
  } else {
    log('Reusing staged ONNX embedding model.');
  }
  if (!fs.existsSync(path.join(stageReranker, 'onnx', 'model_quint8_avx2.onnx'))) {
    log('Copying /opt/knowledge/reranker from local Docker runtime container...');
    run('docker', ['cp', 'globalcrm-server-1:/opt/knowledge/reranker', stageKnowledge]);
  } else {
    log('Reusing staged ONNX reranker model.');
  }

  // 6. Stage portable Windows Python 3.12 + pinned parser & semantic packages
  const stagePython = path.join(stageDir, 'runtime', 'python');
  const stagePythonExe = path.join(stagePython, 'python.exe');
  const pyMarker = path.join(stagePython, '.verified-requirements');
  if (!skipPython && !fs.existsSync(pyMarker)) {
    log('6/6 Staging portable Windows CPython 3.12 + parser/semantic libraries...');
    const pySrc = findPortablePython312();
    fs.rmSync(stagePython, { recursive: true, force: true });
    copyDir(pySrc, stagePython, (_p, e) => e.name !== '__pycache__' && !e.name.endsWith('.pyc'));

    fs.rmSync(path.join(stagePython, 'Lib', 'EXTERNALLY-MANAGED'), { force: true });
    const reqFile = path.join(stageServer, 'semantic', 'requirements.lock');
    // Prefer uv pip install if available (much faster), else python -m pip
    const hasUv = spawnSync('uv', ['--version'], { stdio: 'ignore' }).status === 0;
    const mirror = process.env.PIP_INDEX_URL || 'https://pypi.tuna.tsinghua.edu.cn/simple';
    if (hasUv) {
      run('uv', ['pip', 'install', '--system', '--break-system-packages', '--python', stagePythonExe, '--index-url', mirror, '-r', reqFile]);
    } else {
      run(stagePythonExe, ['-m', 'pip', 'install', '--break-system-packages', '--no-cache-dir', '-i', mirror, '-r', reqFile]);
    }
    prunePythonDir(stagePython);
    fs.writeFileSync(pyMarker, new Date().toISOString(), 'utf8');
  } else {
    log('6/6 Reusing staged portable Python runtime.');
  }

  // Verify staged Python runtime offline!
  log('Verifying staged Python parser + ONNX embedding + sqlite-vec offline...');
  const verifyEnv = {
    ...process.env,
    KNOWLEDGE_TOKENIZER_DIR: stageModel,
    KNOWLEDGE_MODEL_DIR: stageModel,
    KNOWLEDGE_RERANKER_DIR: stageReranker,
    HF_HUB_OFFLINE: '1',
    TRANSFORMERS_OFFLINE: '1',
  };
  run(stagePythonExe, ['-I', path.join(stageServer, 'parsers', 'verify_runtime.py')], { env: verifyEnv });

  // Quick live embedding + sqlite-vec + reranker import probe
  const tmpIdxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'globalcrm-py-probe-'));
  try {
    const probeOut = execFileSync(
      stagePythonExe,
      [
        '-I',
        '-c',
        'import sqlite3, sqlite_vec, onnxruntime, tokenizers, numpy; '
          + 'con = sqlite3.connect(":memory:"); con.enable_load_extension(True); sqlite_vec.load(con); '
          + 'v = con.execute("select vec_version()").fetchone()[0]; '
          + 'print("EMBED_STACK_OK", v, onnxruntime.__version__)',
      ],
      { env: { ...verifyEnv, KNOWLEDGE_INDEX_DIR: tmpIdxDir }, encoding: 'utf8' },
    );
    log(probeOut.trim());
  } finally {
    fs.rmSync(tmpIdxDir, { recursive: true, force: true });
  }

  log('Standalone staging complete and verified!');
}

main();
