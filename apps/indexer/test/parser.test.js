import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_REPO_DIR } from '@patchwork/fixtures';
import { analyzeSnapshot } from '../src/analyzer.js';
import { parseFileAst } from '../src/parser.js';
import { isTestFile } from '../src/test-discovery.js';

async function loadFixtureFiles(dir) {
  const results = [];
  async function walk(curr, rel) {
    const entries = await fs.readdir(curr, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(curr, entry.name);
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(abs, nextRel);
      } else if (entry.isFile()) {
        results.push({
          id: `id:${nextRel}`,
          path: nextRel,
          content: await fs.readFile(abs, 'utf8')
        });
      }
    }
  }
  await walk(dir, '');
  results.sort((a, b) => (a.path < b.path ? -1 : 1));
  return results;
}

describe('test discovery', () => {
  it('identifies test files by convention and supports custom conventions', () => {
    expect(isTestFile('tests/checkout.test.js')).toBe(true);
    expect(isTestFile('src/components/Button.spec.tsx')).toBe(true);
    expect(isTestFile('src/__tests__/math.js')).toBe(true);
    expect(isTestFile('src/checkout.ts')).toBe(false);

    expect(isTestFile('qa/smoke.check.js', { dirNames: ['qa'], fileSuffixes: ['.check.'] })).toBe(true);
  });
});

describe('parseFileAst', () => {
  it('extracts static ESM imports, re-exports, and literal require()', () => {
    const code = [
      "import { a } from './a.js';",
      "import './side-effect';",
      "export { b } from '../b.ts';",
      "const c = require('./c');"
    ].join('\n');

    const parsed = parseFileAst('src/mod.ts', code);
    expect(parsed.syntaxErrors).toEqual([]);
    expect(parsed.dynamicConstructs).toEqual([]);
    expect(parsed.staticImports.map((i) => i.specifier)).toEqual([
      './a.js',
      './side-effect',
      '../b.ts',
      './c'
    ]);
    expect(parsed.staticImports[0].line).toBe(1);
    expect(parsed.staticImports[2].line).toBe(3);
  });

  it('records dynamic import() and non-literal require() without executing code', () => {
    const code = [
      'export const load = (n) => import(`./plugins/${n}.js`);',
      'export const dynReq = (m) => require(m);'
    ].join('\n');

    const parsed = parseFileAst('src/dyn.js', code);
    expect(parsed.dynamicConstructs.map((d) => d.code)).toEqual([
      'DYNAMIC_IMPORT',
      'DYNAMIC_REQUIRE'
    ]);
  });

  it('reports syntax errors without leaking source snippets', () => {
    const parsed = parseFileAst('src/broken.js', 'export const x = ;');
    expect(parsed.syntaxErrors.length).toBeGreaterThan(0);
    expect(parsed.syntaxErrors[0].code).toBe('SYNTAX_ERROR');
    expect(parsed.syntaxErrors[0].message).toContain('src/broken.js:1:');
  });
});

describe('analyzeSnapshot', () => {
  it('analyzes sample-repo fixture with cycles, test edges, and dynamic import warning', async () => {
    const files = await loadFixtureFiles(SAMPLE_REPO_DIR);
    const result = analyzeSnapshot(files);

    expect(result.state).toBe('partial');

    const byPath = new Map(files.map((f) => [f.id, f.path]));
    const resolvedPairs = result.edges
      .filter((e) => e.targetFileId)
      .map((e) => `${byPath.get(e.sourceFileId)} -> ${byPath.get(e.targetFileId)} [${e.kind}]`);

    expect(resolvedPairs).toContain('src/checkout.ts -> src/pricing.js [imports]');
    expect(resolvedPairs).toContain('src/pricing.js -> src/math.js [imports]');
    expect(resolvedPairs).toContain('src/cycleA.js -> src/cycleB.js [imports]');
    expect(resolvedPairs).toContain('src/cycleB.js -> src/cycleA.js [imports]');
    expect(resolvedPairs).toContain('tests/checkout.test.js -> src/checkout.ts [test_imports]');
    expect(resolvedPairs).toContain('tests/pricing.test.js -> src/pricing.js [test_imports]');

    expect(result.issues.some((i) => i.code === 'DYNAMIC_IMPORT')).toBe(true);
  });

  it('resolves aliases, extensionless/index imports, and surfaces unresolved local imports', () => {
    const files = [
      { id: '1', path: 'src/utils/index.ts', content: 'export const u = 1;' },
      { id: '2', path: 'src/app.ts', content: "import { u } from '@/utils';\nimport './missing.js';" }
    ];
    const result = analyzeSnapshot(files);
    expect(result.state).toBe('partial');
    expect(result.edges).toHaveLength(2);
    expect(result.edges[0].targetFileId).toBe('1');
    expect(result.edges[0].confidence).toBe('direct_static');
    expect(result.edges[1].targetFileId).toBeNull();
    expect(result.edges[1].unresolvedSpecifier).toBe('./missing.js');
    expect(result.edges[1].confidence).toBe('incomplete_context');
    expect(result.issues.some((i) => i.code === 'UNRESOLVED_IMPORT')).toBe(true);
  });
});
