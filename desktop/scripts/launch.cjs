'use strict';
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const desktopDir = path.resolve(__dirname, '..');
const electronPkg = path.join(desktopDir, 'node_modules', 'electron', 'package.json');
const electronExe = path.join(desktopDir, 'node_modules', 'electron', 'dist', 'electron.exe');
const url = process.argv[2] || process.env.CRM_URL || 'http://crm-preview.localhost:18138';

const env = {
  ...process.env,
  CRM_URL: url,
  ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
  ELECTRON_BUILDER_BINARIES_MIRROR: 'https://npmmirror.com/mirrors/electron-builder-binaries/',
};
delete env.ELECTRON_RUN_AS_NODE;

if (!fs.existsSync(electronPkg)) {
  console.log('[GlobalCRM Desktop] Installing dependencies...');
  const r = spawnSync('npm', ['install'], { cwd: desktopDir, stdio: 'inherit', shell: true, env });
  if (r.status !== 0) process.exit(r.status || 1);
}

if (!fs.existsSync(electronExe)) {
  console.log('[GlobalCRM Desktop] Downloading Chromium runtime...');
  const r = spawnSync(process.execPath, [path.join(desktopDir, 'node_modules', 'electron', 'install.js')], {
    cwd: desktopDir,
    stdio: 'inherit',
    env,
  });
  if (r.status !== 0) process.exit(r.status || 1);
}

const detach = process.argv.includes('--detach');
if (detach) {
  const child = spawn(electronExe, [desktopDir], {
    cwd: desktopDir,
    env,
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  process.exit(0);
}

const child = spawn(electronExe, [desktopDir], {
  cwd: desktopDir,
  stdio: 'inherit',
  env,
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
