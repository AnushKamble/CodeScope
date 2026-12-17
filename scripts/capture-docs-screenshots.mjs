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
    await page.goto('http://127.0.0.1:4174');

    const graphSection = page.getByRole('region', { name: 'Interactive dependency graph explorer' });
    await graphSection.getByText('Showing 8 of 8 nodes and 6 of 6 edges').waitFor({ state: 'visible' });
    await page.waitForTimeout(350);

    // 1. Main interactive graph explorer
    await graphSection.screenshot({ path: path.join(outDir, '01-graph-explorer.png') });

    // 2. Node search & inspector (src/pricing.js)
    await graphSection.getByLabel('Search graph files').fill('pricing.js');
    await graphSection
      .getByRole('region', { name: 'Graph search results' })
      .getByRole('button', { name: 'src/pricing.js' })
      .click();
    await page.waitForTimeout(250);
    await graphSection.screenshot({ path: path.join(outDir, '02-node-inspector-search.png') });

    // 3. Test impact visualization (src/math.js modified)
    await graphSection.getByRole('button', { name: 'Reset graph' }).click();
    await page.getByRole('checkbox', { name: /src\/math\.js/ }).check();
    await page.getByRole('button', { name: /Analyze Impact \(1\)/ }).click();
    await page.getByRole('heading', { name: /Candidate Tests \(2\)/ }).waitFor({ state: 'visible' });
    await page.waitForTimeout(350);
    await graphSection.screenshot({ path: path.join(outDir, '03-test-impact-visualization.png') });

    // 4. Recommendation explanation path (tests/checkout.test.js)
    const explainPanel = graphSection.getByRole('region', { name: 'Impact explanation panel' });
    await explainPanel.getByRole('button', { name: 'tests/checkout.test.js' }).click();
    await page.waitForTimeout(250);
    await graphSection.screenshot({ path: path.join(outDir, '04-explanation-path.png') });

    // 5. Snapshot overview, issues & export preview
    await page.getByRole('button', { name: 'Preview Export' }).click();
    await page.getByLabel('Export preview').waitFor({ state: 'visible' });
    await page.locator('.workspace-grid').screenshot({ path: path.join(outDir, '05-snapshot-issues-export.png') });

    console.log('Captured 5 screenshots in docs/screenshots/');
  } finally {
    await browser.close();
  }
} finally {
  apiProc.kill();
  webProc.kill();
}
