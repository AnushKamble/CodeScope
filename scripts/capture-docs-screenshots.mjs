import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../apps/web/node_modules/@playwright/test/index.mjs';

const outDir = path.resolve('docs/screenshots');
await fs.mkdir(outDir, { recursive: true });

const apiProc = spawn('node', [path.resolve('apps/web/e2e/test-server.js')], {
  env: { ...process.env, PORT: '3101' },
  stdio: 'ignore'
});

const webProc = spawn(
  'pnpm',
  ['--filter', '@patchwork/web', 'preview', '--host', '127.0.0.1', '--port', '4174'],
  {
    env: { ...process.env, VITE_API_PROXY: 'http://127.0.0.1:3101' },
    stdio: 'ignore',
    shell: process.platform === 'win32'
  }
);

async function waitForUrl(url, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

try {
  await waitForUrl('http://127.0.0.1:3101/api/v1/health');
  await waitForUrl('http://127.0.0.1:4174');

  const browser = await chromium.launch({
    headless: true,
    channel: process.platform === 'win32' ? 'chrome' : undefined
  });

  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

    // 1. Workspace Home
    await page.goto('http://127.0.0.1:4174/');
    await page.getByRole('region', { name: 'Recent repositories' }).waitFor({ state: 'visible' });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(outDir, '01-workspace-home.png') });

    // 2. Impact Analysis
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await page.getByRole('button', { name: 'Open Impact Analysis' }).click();
    await page.getByRole('checkbox', { name: /src\/math\.js/ }).check();
    await page.getByRole('button', { name: /Analyze impact \(1\)/ }).click();
    await page.getByRole('region', { name: 'Recommendation evidence' }).waitFor({ state: 'visible' });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(outDir, '02-impact-analysis.png') });

    // 3. Dedicated 3-Pane Graph Explorer (with explanation path highlighted)
    await page.getByRole('button', { name: 'Open in Graph Explorer' }).first().click();
    const graphSection = page.getByRole('region', { name: 'Interactive dependency graph explorer' });
    await graphSection.getByText('8/8 nodes').waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(outDir, '03-graph-explorer.png') });

    // 4. Diagnostics
    await page.getByRole('button', { name: /Diagnostics/ }).click();
    await page.getByRole('region', { name: 'Diagnostics list' }).waitFor({ state: 'visible' });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(outDir, '04-diagnostics.png') });

    // 5. History
    await page.getByRole('button', { name: /History/ }).click();
    await page.getByRole('region', { name: 'Snapshot history table' }).waitFor({ state: 'visible' });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(outDir, '05-snapshot-history.png') });

    console.log('Captured 5 multi-page screenshots in docs/screenshots/');
  } finally {
    await browser.close();
  }
} finally {
  apiProc.kill();
  webProc.kill();
}
