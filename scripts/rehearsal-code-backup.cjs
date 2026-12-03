const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
async function main() {
  const ref = git(['symbolic-ref', 'HEAD']);
  const commit = git(['rev-parse', ref]);
  const directory = path.join(root, 'tmp', 'upgrade-rehearsal', 'code-backups');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const run = fs.mkdtempSync(path.join(directory, commit.slice(0, 12) + '-'));
  const bundle = path.join(run, 'candidate.bundle');
  const restore = path.join(run, 'restore.git');
  git(['bundle', 'create', bundle, ref]);
  git(['bundle', 'verify', bundle]);
  git(['clone', '--bare', '--no-local', bundle, restore]);
  const restored = (...args) => git(['--git-dir=' + restore, ...args]);
  assert.equal(restored('rev-parse', ref), commit);
  restored('fsck', '--full');
  const tree = restored('rev-parse', commit + '^{tree}');
  assert.equal(tree, git(['rev-parse', commit + '^{tree}']));
  for (const file of ['server/package-lock.json', 'web/package-lock.json', 'compose.yaml']) {
    restored('cat-file', '-e', commit + ':' + file);
  }
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(bundle)) hash.update(chunk);
  const receipt = { ref, commit, tree, sha256: hash.digest('hex'), bytes: fs.statSync(bundle).size, verifiedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(run, 'receipt.json'), JSON.stringify(receipt, null, 2), { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ directory: run, ...receipt }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
