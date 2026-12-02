'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');

const url = process.argv[2] || process.env.CRM_URL || 'http://crm-preview.localhost:18138';
const electronBin = require('electron');

const child = spawn(electronBin, [path.resolve(__dirname, '..')], {
  stdio: 'inherit',
  env: {
    ...process.env,
    CRM_URL: url,
  },
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
