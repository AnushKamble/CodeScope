import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '../apps/web/node_modules/@playwright/test/index.mjs';

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function buildSyntheticElements(nodeCount = 1000, edgeCount = 5000) {
  const nodes = [];
  const edges = [];
  for (let i = 0; i < nodeCount; i += 1) {
    const isTest = i % 10 === 9;
    const p = isTest ? `tests/mod_${i}.test.js` : `src/mod_${i}.js`;
    nodes.push({
      group: 'nodes',
      data: {
        id: p,
        label: isTest ? `mod_${i}.test.js` : `mod_${i}.js`,
        path: p,
        isTest
      }
    });
  }
  const seen = new Set();
  for (let e = 0; e < edgeCount; e += 1) {
    const srcIdx = e % nodeCount;
    const tgtIdx = (srcIdx + 1 + Math.floor(e / nodeCount) * 7) % nodeCount;
    if (srcIdx === tgtIdx) continue;
    const src = nodes[srcIdx].data.id;
    const tgt = nodes[tgtIdx].data.id;
    const id = `${src}->${tgt}`;
    if (seen.has(id)) continue;
    seen.add(id);
    edges.push({
      group: 'edges',
      data: {
        id,
        source: src,
        target: tgt,
        kind: nodes[srcIdx].data.isTest ? 'test_imports' : 'imports'
      }
    });
  }
  return [...nodes, ...edges];
}

const cytoscapeBundlePath = path.resolve('apps/web/node_modules/cytoscape/dist/cytoscape.min.js');
const cytoscapeScript = await fs.readFile(cytoscapeBundlePath, 'utf8');
const elements = buildSyntheticElements(1000, 5000);

const browser = await chromium.launch({
  headless: true,
  channel: process.env.CI ? undefined : 'chrome'
});

const runs = [];
let browserVersion = 'unknown';

try {
  browserVersion = browser.version();
  for (let r = 0; r < 3; r += 1) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.setContent('<div id="cy" style="width:1000px;height:600px;"></div>');
    await page.addScriptTag({ content: cytoscapeScript });

    const metrics = await page.evaluate((els) => {
      const container = document.getElementById('cy');

      const tInitStart = performance.now();
      const cy = window.cytoscape({
        container,
        elements: els,
        style: [
          { selector: 'node', style: { label: 'data(label)', width: 18, height: 18 } },
          { selector: 'edge', style: { width: 1, 'target-arrow-shape': 'triangle' } },
          { selector: '.dimmed', style: { opacity: 0.15 } },
          { selector: '.highlighted', style: { opacity: 1, 'border-width': 3 } }
        ]
      });
      const initMs = performance.now() - tInitStart;

      const tLayoutStart = performance.now();
      cy.layout({
        name: 'breadthfirst',
        directed: true,
        animate: false,
        spacingFactor: 1.1
      }).run();
      cy.fit(undefined, 20);
      const layoutMs = performance.now() - tLayoutStart;

      const tFilterStart = performance.now();
      cy.batch(() => {
        cy.nodes('[?isTest]').style('display', 'none');
      });
      const filterMs = performance.now() - tFilterStart;

      const tSelectStart = performance.now();
      cy.batch(() => {
        const target = cy.getElementById('src/mod_10.js');
        const neighborhood = target.closedNeighborhood();
        cy.elements().addClass('dimmed');
        neighborhood.removeClass('dimmed').addClass('highlighted');
      });
      const selectHighlightMs = performance.now() - tSelectStart;

      const usedHeapMiB =
        performance.memory && typeof performance.memory.usedJSHeapSize === 'number'
          ? Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2))
          : null;

      cy.destroy();
      return {
        nodeCount: els.filter((x) => x.group === 'nodes').length,
        edgeCount: els.filter((x) => x.group === 'edges').length,
        initMs: Number(initMs.toFixed(2)),
        layoutMs: Number(layoutMs.toFixed(2)),
        firstUsableMs: Number((initMs + layoutMs).toFixed(2)),
        filterMs: Number(filterMs.toFixed(2)),
        selectHighlightMs: Number(selectHighlightMs.toFixed(2)),
        usedHeapMiB
      };
    }, elements);

    runs.push(metrics);
    await page.close();
  }
} finally {
  await browser.close();
}

const commitSha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
const cpus = os.cpus();

const report = {
  timestamp: new Date().toISOString(),
  commit: commitSha,
  environment: {
    os: `${os.platform()} ${os.release()} (${os.arch()})`,
    cpu: cpus[0]?.model || 'unknown',
    cpuCores: cpus.length,
    totalRamGiB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
    browser: `Chrome ${browserVersion} (headless via Playwright)`
  },
  layout: 'breadthfirst (directed, animate: false)',
  graphSize: {
    nodes: runs[0].nodeCount,
    edges: runs[0].edgeCount
  },
  runs,
  medians: {
    initMs: Number(median(runs.map((r) => r.initMs)).toFixed(2)),
    layoutMs: Number(median(runs.map((r) => r.layoutMs)).toFixed(2)),
    firstUsableMs: Number(median(runs.map((r) => r.firstUsableMs)).toFixed(2)),
    filterMs: Number(median(runs.map((r) => r.filterMs)).toFixed(2)),
    selectHighlightMs: Number(median(runs.map((r) => r.selectHighlightMs)).toFixed(2)),
    usedHeapMiB: runs[0].usedHeapMiB !== null ? Number(median(runs.map((r) => r.usedHeapMiB)).toFixed(2)) : null
  }
};

const dateStr = report.timestamp.slice(0, 10);
const outDir = path.resolve('benchmarks/results');
await fs.mkdir(outDir, { recursive: true });
const outPath = path.join(outDir, `viz-${dateStr}-${commitSha}.json`);
await fs.writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log(JSON.stringify({ outPath, report }, null, 2));
