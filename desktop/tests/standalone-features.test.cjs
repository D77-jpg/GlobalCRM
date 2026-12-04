'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const {
  compareSemver,
  isAllowedDownloadUrl,
  checkForUpdates,
  downloadInstaller,
} = require('../src/updater.cjs');
const {
  inspectBundleSource,
  stageBundlePayloads,
} = require('../src/bundle-import.cjs');

function sha256Buf(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256FileSync(p) {
  return sha256Buf(fs.readFileSync(p));
}

test('SemVer comparison and download URL allowlist', () => {
  assert.equal(compareSemver('v3.0.1', '3.0.0'), 1);
  assert.equal(compareSemver('3.1.0', '3.0.9'), 1);
  assert.equal(compareSemver('3.0.0', 'v3.0.0'), 0);
  assert.equal(compareSemver('3.0.0', '3.0.0-beta.1'), 1);
  assert.equal(compareSemver('2.9.9', '3.0.0'), -1);

  assert.equal(isAllowedDownloadUrl('https://github.com/D77-jpg/GlobalCRM/releases/download/v3.0.1/GlobalCRM-Standalone-Setup-3.0.1-x64.exe'), true);
  assert.equal(isAllowedDownloadUrl('https://objects.githubusercontent.com/some/asset.exe'), true);
  assert.equal(isAllowedDownloadUrl('http://github.com/D77-jpg/GlobalCRM/releases/download/v3.0.1/setup.exe'), false);
  assert.equal(isAllowedDownloadUrl('https://evil.example.com/setup.exe'), false);
});

test('GitHub Releases updater checks version, verifies SHA-256, and rejects tampering', async () => {
  const installerBytes = crypto.randomBytes(64 * 1024);
  const installerSha = sha256Buf(installerBytes);
  let serveTampered = false;
  let return404 = false;

  const server = http.createServer((req, res) => {
    const addr = server.address();
    const base = `http://127.0.0.1:${addr.port}`;
    if (req.url === '/repos/D77-jpg/GlobalCRM/releases/latest') {
      if (return404) {
        res.writeHead(404);
        res.end('{}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          tag_name: 'v3.1.0',
          name: 'GlobalCRM v3.1.0',
          body: '- Fixed edge case\n- Improved workflow',
          html_url: 'https://github.com/D77-jpg/GlobalCRM/releases/tag/v3.1.0',
          assets: [
            {
              name: 'GlobalCRM-Standalone-Setup-3.1.0-x64.exe',
              size: installerBytes.length,
              browser_download_url: `${base}/download/GlobalCRM-Standalone-Setup-3.1.0-x64.exe`,
            },
            {
              name: 'GlobalCRM-Standalone-Setup-3.1.0-x64.exe.sha256',
              size: 120,
              browser_download_url: `${base}/download/GlobalCRM-Standalone-Setup-3.1.0-x64.exe.sha256`,
            },
          ],
        }),
      );
      return;
    }
    if (req.url === '/download/GlobalCRM-Standalone-Setup-3.1.0-x64.exe.sha256') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(`${installerSha}  GlobalCRM-Standalone-Setup-3.1.0-x64.exe\n`);
      return;
    }
    if (req.url === '/download/GlobalCRM-Standalone-Setup-3.1.0-x64.exe') {
      const payload = serveTampered ? Buffer.from(installerBytes).fill(0x41, 0, 16) : installerBytes;
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(payload.length),
      });
      res.end(payload);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const apiBaseUrl = `http://127.0.0.1:${port}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcrm-updater-test-'));

  try {
    // 1. Detects newer release & SHA-256 asset
    const res = await checkForUpdates({ currentVersion: '3.0.0', apiBaseUrl });
    assert.equal(res.status, 'update-available');
    assert.equal(res.latestVersion, '3.1.0');
    assert.equal(res.asset.expectedSha256, installerSha);

    // 2. Downloads cleanly & passes SHA-256 verification
    const dl = await downloadInstaller({
      downloadUrl: res.asset.downloadUrl,
      fileName: res.asset.name,
      expectedSize: res.asset.size,
      expectedSha256: res.asset.expectedSha256,
      destDir: tmpDir,
      allowLoopback: true,
    });
    assert.equal(dl.sha256, installerSha);
    assert.equal(fs.existsSync(dl.filePath), true);

    // 3. Rejects tampered file and cleans up .part
    serveTampered = true;
    await assert.rejects(
      downloadInstaller({
        downloadUrl: res.asset.downloadUrl,
        fileName: 'tampered.exe',
        expectedSize: res.asset.size,
        expectedSha256: res.asset.expectedSha256,
        destDir: tmpDir,
        allowLoopback: true,
      }),
      /SHA-256/,
    );
    assert.equal(fs.existsSync(path.join(tmpDir, 'tampered.exe')), false);
    assert.equal(fs.existsSync(path.join(tmpDir, 'tampered.exe.part')), false);

    // 4. Reports up-to-date when same version
    const upToDate = await checkForUpdates({ currentVersion: '3.1.0', apiBaseUrl });
    assert.equal(upToDate.status, 'up-to-date');

    // 5. Handles 404 (no published releases yet) gracefully
    return404 = true;
    const noRel = await checkForUpdates({ currentVersion: '3.0.0', apiBaseUrl });
    assert.equal(noRel.status, 'up-to-date');
    assert.equal(noRel.reason, 'no-release');
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Bundle inspector validates folder & zip archives and rejects tampered files', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcrm-bundle-test-'));
  const tarExe = process.platform === 'win32'
    ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';

  try {
    const bundleDir = path.join(workDir, 'acme');
    const rawDump = path.join(workDir, 'raw-dump', 'cdlm');
    const rawUploads = path.join(workDir, 'raw-uploads');
    const rawIdx = path.join(workDir, 'raw-idx');
    fs.mkdirSync(bundleDir, { recursive: true });
    fs.mkdirSync(rawDump, { recursive: true });
    fs.mkdirSync(path.join(rawUploads, 'mail', 'proj1'), { recursive: true });
    fs.mkdirSync(rawIdx, { recursive: true });

    // Minimal valid empty BSON documents (5 bytes: int32(5) + 0x00)
    const emptyBson = Buffer.from([0x05, 0x00, 0x00, 0x00, 0x00]);
    fs.writeFileSync(path.join(rawDump, 'projects.bson'), emptyBson);
    fs.writeFileSync(path.join(rawDump, 'users.bson'), emptyBson);
    fs.writeFileSync(path.join(rawUploads, 'mail', 'proj1', 'sample.txt'), 'hello');
    fs.writeFileSync(path.join(rawIdx, 'semantic.sqlite3'), 'SQLite format 3\0mock');

    execFileSync(tarExe, ['-czf', path.join(bundleDir, 'mongo-dump.tar.gz'), '-C', path.join(workDir, 'raw-dump'), 'cdlm']);
    execFileSync(tarExe, ['-czf', path.join(bundleDir, 'uploads.tar.gz'), '-C', rawUploads, '.']);
    execFileSync(tarExe, ['-czf', path.join(bundleDir, 'knowledge-index.tar.gz'), '-C', rawIdx, 'semantic.sqlite3']);

    const envContent = [
      'JWT_SECRET=FictionalTestJwtSecretValueAtLeast32Chars1234',
      'MAIL_CREDENTIAL_ENCRYPTION_KEY=FictionalTestMailEncKeyAtLeast32Chars5678',
      'ADMIN_USERNAME=admin',
      'ADMIN_PASSWORD=FictionalAdminPass987654321!',
      'MAIL_TRANSPORT=smtp',
      'IMAP_ENABLED=true',
    ].join('\n');
    fs.writeFileSync(path.join(bundleDir, '.env.production'), envContent, 'utf8');

    const files = {};
    for (const name of ['.env.production', 'mongo-dump.tar.gz', 'uploads.tar.gz', 'knowledge-index.tar.gz']) {
      const full = path.join(bundleDir, name);
      files[name] = { sizeBytes: fs.statSync(full).size, sha256: sha256FileSync(full) };
    }
    const manifest = {
      schemaVersion: 1,
      exportedAt: '2026-12-03T00:00:00.000Z',
      bundleKey: 'acme',
      project: { id: '507f1f77bcf86cd799439011', name: 'Acme Packaging', slug: 'acme', code: 'ACM', brandKey: 'acme' },
      keptUsers: [{ username: 'admin', role: 'admin' }],
      collectionCounts: { customers: 12, mailmessages: 34 },
      uploads: { fileCount: 1, totalBytes: 5 },
      semanticIndex: { included: true },
      files,
    };
    fs.writeFileSync(path.join(bundleDir, 'bundle-manifest.json'), JSON.stringify(manifest, null, 2));

    // 1. Inspect folder directly & stage payloads
    const inspected = await inspectBundleSource(bundleDir);
    assert.equal(inspected.manifest.bundleKey, 'acme');
    assert.equal(inspected.bundleConfig.envOverrides.MAIL_TRANSPORT, 'smtp');
    assert.equal(inspected.bundleConfig.envOverrides.IMAP_ENABLED, 'true');

    const stageDir = path.join(workDir, 'stage-out');
    const staged = await stageBundlePayloads(inspected.bundleDir, inspected.manifest, stageDir);
    assert.equal(fs.existsSync(path.join(staged.cdlmDir, 'projects.bson')), true);
    assert.equal(fs.existsSync(path.join(staged.uploadsDir, 'mail', 'proj1', 'sample.txt')), true);
    assert.equal(staged.semanticRestored, true);
    inspected.cleanup();

    // 2. Archive into .zip and inspect archive directly
    const zipPath = path.join(workDir, 'acme-bundle.zip');
    execFileSync(tarExe, ['-a', '-cf', zipPath, '-C', workDir, 'acme']);
    const inspectedZip = await inspectBundleSource(zipPath);
    assert.equal(inspectedZip.manifest.project.name, 'Acme Packaging');
    inspectedZip.cleanup();

    // 3. Tamper with uploads.tar.gz and assert SHA-256 rejection
    fs.appendFileSync(path.join(bundleDir, 'uploads.tar.gz'), 'tamper');
    await assert.rejects(inspectBundleSource(bundleDir), /SHA-256/);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('desktop afterPack icon hook is configured and exports stampWindowsExecutable', () => {
  const desktopPkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));
  assert.equal(desktopPkg.build.afterPack, './scripts/after-pack-icon.cjs');
  assert.equal(fs.existsSync(path.resolve(__dirname, '../assets/icon.ico')), true);
  const hook = require('../scripts/after-pack-icon.cjs');
  assert.equal(typeof hook, 'function');
  assert.equal(typeof hook.stampWindowsExecutable, 'function');
});
