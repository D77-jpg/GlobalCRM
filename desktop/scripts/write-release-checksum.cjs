'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const desktopDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(desktopDir, 'package.json'), 'utf8'));
const releaseDir = path.join(desktopDir, 'release');
const exeName = `GlobalCRM-Standalone-Setup-${pkg.version}-x64.exe`;
const exePath = path.join(releaseDir, exeName);

if (!fs.existsSync(exePath)) {
  throw new Error(`Installer not found: ${exePath}`);
}

const hash = crypto.createHash('sha256');
const fd = fs.openSync(exePath, 'r');
try {
  const buf = Buffer.allocUnsafe(1024 * 1024);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
    hash.update(buf.subarray(0, n));
  }
} finally {
  fs.closeSync(fd);
}

const digest = hash.digest('hex');
const shaFile = `${exePath}.sha256`;
fs.writeFileSync(shaFile, `${digest}  ${exeName}\n`, 'utf8');
console.log(`[checksum] ${exeName} sha256=${digest}`);
console.log(`[checksum] Wrote ${shaFile}`);
