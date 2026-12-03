const { execFileSync, spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

const root = path.resolve(__dirname, '..');
const environments = {
  development: { project: 'globalcrm-upgrade-dev', port: 18081, db: 'cdlm_upgrade_dev' },
  staging: { project: 'globalcrm-upgrade-stage', port: 18082, db: 'cdlm_upgrade_stage' },
  candidate: { project: 'globalcrm-upgrade-candidate', port: 18084, db: 'cdlm_upgrade_candidate', appEnv: 'staging' },
  'model-check': { project: 'globalcrm-model-check', port: 18086, db: 'cdlm_model_check', appEnv: 'staging' },
};
const commands = {
  config: ['config', '--quiet'],
  build: ['build', 'server', 'web'],
  up: ['up', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '240'],
  ps: ['ps', '--all'],
  stop: ['stop'],
};

function settings(name) {
  const { project, port, db } = environments[name];
  const directory = path.join(root, 'tmp', 'upgrade-rehearsal');
  const file = path.join(directory, `${project}.env`);
  const secretKeys = ['MONGO_ROOT_PASSWORD', 'JWT_SECRET', 'ADMIN_PASSWORD', 'MAIL_CREDENTIAL_ENCRYPTION_KEY'];
  const serialize = (secrets) => [
    `APP_ENV=${environments[name].appEnv ?? name}`,
    'MONGO_ROOT_USERNAME=rehearsaladmin',
    ...secretKeys.map(key => `${key}=${secrets[key]}`),
    `MONGODB_URI=mongodb://rehearsaladmin:${secrets.MONGO_ROOT_PASSWORD}@mongo:27017/${db}?authSource=admin&replicaSet=rs0`,
    `GLOBALCRM_HTTP_PORT=${port}`,
    'TRACKING_BASE_URL=https://crm-rehearsal.example.test',
    `CORS_ORIGIN=http://127.0.0.1:${port}`,
    'COOKIE_SECURE=false',
    'MAIL_TRANSPORT=mock',
    'IMAP_ENABLED=false',
    'OIDC_ENABLED=false',
    'STORAGE_PROVIDER=local',
    'CRM_EDITION=self_hosted',
  ].sort().join('\n');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) {
    const secrets = Object.fromEntries(secretKeys.map(key => [key, randomBytes(32).toString('hex')]));
    fs.writeFileSync(file, serialize(secrets) + '\n', { mode: 0o600, flag: 'wx' });
  }
  const contents = fs.readFileSync(file, 'utf8');
  const secrets = parseEnv(contents);
  const normalized = contents.split(/\r?\n/).filter(Boolean).sort().join('\n');
  if (secretKeys.some(key => !/^[a-f0-9]{64}$/.test(secrets[key])) || normalized !== serialize(secrets)) {
    throw new Error('Rehearsal settings differ from the isolated fixture configuration.');
  }
  return file;
}

function compose(name, tag, args, options = {}, workbuddy = false) {
  if (!Object.hasOwn(environments, name) || !/^[a-z0-9][a-z0-9.-]{0,79}$/.test(tag)) {
    throw new Error('Choose development or staging and a local rehearsal image tag.');
  }
  // Pass only OS settings required to find the local Docker CLI. Application and
  // Compose variables from the calling shell cannot override the rehearsal file.
  const allowed = new Set([
    'path', 'pathext', 'systemroot', 'windir', 'comspec', 'home', 'userprofile',
    'appdata', 'localappdata', 'programdata', 'programfiles', 'programfiles(x86)',
    'programw6432', 'tmp', 'temp', 'xdg_runtime_dir',
  ]);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase())));
  const context = execFileSync('docker', ['context', 'show'], { cwd: root, env, encoding: 'utf8' }).trim();
  const endpoint = execFileSync('docker', ['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'], { cwd: root, env, encoding: 'utf8' }).trim();
  if (!/^(?:npipe:\/\/\/\/\.\/pipe\/|unix:\/\/\/)/.test(endpoint)) {
    throw new Error('Rehearsal requires a local Docker socket.');
  }
  env.REHEARSAL_SERVER_IMAGE = `globalcrm-rehearsal-server:${tag}`;
  env.REHEARSAL_WEB_IMAGE = `globalcrm-rehearsal-web:${tag}`;
  if (workbuddy) {
    if (name !== 'development') throw new Error('The WorkBuddy rehearsal is restricted to development.');
    env.AI_ALLOWED_INTERNAL_ORIGINS = 'http://workbuddy-model:7863';
  }
  return spawnSync('docker', [
    '--context', context, 'compose', '-p', environments[name].project,
    '--env-file', settings(name), '-f', 'compose.yaml', '-f', 'compose.rehearsal.yaml',
    ...(name === 'candidate' ? ['-f', 'compose.rehearsal-candidate.yaml'] : []),
    ...(name === 'model-check' ? ['-f', 'compose.rehearsal-model-check.yaml'] : []),
    ...(workbuddy ? ['-f', 'compose.rehearsal-workbuddy.yaml'] : []), ...args,
  ], { cwd: root, env, stdio: 'inherit', ...options });
}

if (require.main === module) {
  const [name, tag, command, ...extra] = process.argv.slice(2);
  try {
    const modelCommands = {
      'up-workbuddy': commands.up,
      'refresh-model-relay': ['up', '--no-deps', '--no-build', '--pull', 'never', '--force-recreate', '--wait', '--wait-timeout', '240', 'workbuddy-model'],
      'stop-workbuddy': ['stop', 'workbuddy-model'],
    };
    const workbuddy = name === 'development' && Object.hasOwn(modelCommands, command);
    if (extra.length || (!workbuddy && !Object.hasOwn(commands, command))) {
      throw new Error('Choose config, build, up, ps, stop or development-only up-workbuddy / refresh-model-relay / stop-workbuddy.');
    }
    const args = workbuddy ? modelCommands[command] : commands[command];
    const result = compose(name, tag, args, {}, workbuddy);
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { compose, environments, settings };
