// Temporary single-host ingress for the staging cutover exercise.
// Both API versions use the rehearsal replica set. Only the canonical worker claims jobs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { compose } = require('./rehearsal-compose.cjs');

const origin = 'http://127.0.0.1:18083';
const services = ['audit-edge', 'audit-api', 'audit-web'];

function configuration(standby) {
  const api = standby ? 'audit-api' : 'server';
  const web = standby ? 'audit-web' : 'web';
  return `pid /tmp/nginx.pid;
events { worker_connections 512; }
http {
  access_log off;
  error_log /dev/null;
  client_body_temp_path /tmp/nginx/client_body;
  proxy_temp_path /tmp/nginx/proxy;
  fastcgi_temp_path /tmp/nginx/fastcgi;
  uwsgi_temp_path /tmp/nginx/uwsgi;
  scgi_temp_path /tmp/nginx/scgi;
  server {
    listen 8080;
    client_max_body_size 30m;
    proxy_buffering off;
    proxy_next_upstream off;
    proxy_set_header Host $http_host;
    add_header X-Rehearsal-Route ${standby ? 'standby' : 'primary'} always;
    location /api/ { proxy_pass http://${api}:5000; }
    location / { proxy_pass http://${web}:8080; }
  }
}`;
}

function stagingIngress(candidate) {
  assert.match(candidate, /^[a-z0-9][a-z0-9.-]{0,79}$/);
  const directory = fs.mkdtempSync(path.resolve(__dirname, '../tmp/upgrade-rehearsal/ingress-'));
  const file = path.join(directory, 'overlay.json');
  const proxy = path.join(directory, 'nginx.conf');
  // The overlay defines only extra staging services. The web copy has no published port.
  const overlay = {
    services: {
      'audit-api': { extends: { file: path.resolve(__dirname, '../compose.yaml'), service: 'server' },
        image: 'globalcrm-rehearsal-server:' + candidate, restart: 'no' },
      'audit-web': {
        image: 'globalcrm-rehearsal-web:' + candidate, networks: ['internal'], restart: 'no',
        healthcheck: { test: ['CMD', 'wget', '-q', '-O', '/dev/null', 'http://127.0.0.1:8080/'], interval: '2s' },
      },
      'audit-edge': {
        image: 'globalcrm-rehearsal-web:' + candidate, networks: ['internal', 'rehearsal_ingress'],
        ports: ['127.0.0.1:18083:8080'], restart: 'no',
        volumes: [{ type: 'bind', source: directory, target: '/audit', read_only: true }],
        command: ['nginx', '-c', '/audit/nginx.conf', '-g', 'daemon off;'],
        healthcheck: { test: ['CMD', 'wget', '-q', '-O', '/dev/null', 'http://127.0.0.1:8080/api/health/ready'], interval: '2s' },
      },
    },
  };
  fs.writeFileSync(file, JSON.stringify(overlay), { flag: 'wx' });
  fs.writeFileSync(proxy, configuration(false), { flag: 'wx' });
  function command(args) {
    const r = compose('staging', candidate, ['-f', file, ...args], { stdio: 'pipe', encoding: 'utf8' });
    if (r.status !== 0) throw new Error('staging ingress ' + args[0] + ' failed: ' + (r.stderr || '').slice(-1200));
  }
  return {
    origin,
    start() {
      command(['up', '-d', '--wait', '--wait-timeout', '180', '--no-deps', '--no-build', '--pull', 'never', 'audit-api', 'audit-web']);
      command(['up', '-d', '--wait', '--wait-timeout', '60', '--no-deps', '--no-build', '--pull', 'never', 'audit-edge']);
    },
    async route(standby) {
      fs.writeFileSync(proxy, configuration(standby));
      command(['exec', '-T', 'audit-edge', 'nginx', '-t', '-c', '/audit/nginx.conf']);
      command(['exec', '-T', 'audit-edge', 'nginx', '-c', '/audit/nginx.conf', '-s', 'reload']);
      const until = Date.now() + 10000;
      while (Date.now() < until) {
        const r = await fetch(origin + '/api/health/ready', { redirect: 'error', signal: AbortSignal.timeout(2000) });
        if (r.ok && r.headers.get('x-rehearsal-route') === (standby ? 'standby' : 'primary')) return;
        await delay(150);
      }
      throw new Error('staging ingress route did not become ready');
    },
    stop() { command(['stop', ...services]); },
  };
}

module.exports = { stagingIngress };
