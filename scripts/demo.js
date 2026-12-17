import { spawn } from 'node:child_process';
import path from 'node:path';

console.log('Starting Patchwork offline local demo...');
console.log('API: http://127.0.0.1:3001');
console.log('Web UI: http://127.0.0.1:4173');
console.log('Press Ctrl+C to stop.');

const apiProc = spawn('node', [path.resolve('apps/web/e2e/test-server.js')], {
  stdio: 'inherit'
});

const webProc = spawn('pnpm', ['--filter', '@patchwork/web', 'preview', '--host', '127.0.0.1', '--port', '4173'], {
  stdio: 'inherit',
  shell: process.platform === 'win32'
});

function shutdown() {
  apiProc.kill();
  webProc.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
