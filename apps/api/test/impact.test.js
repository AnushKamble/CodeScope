import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import {
  buildBoundedGraph,
  computeReverseImpact,
  formatTestPlanExport
} from '../src/impact.js';

const SNAPSHOT_ID = '11111111-1111-4111-8111-111111111111';

function createFixtureGraphData() {
  const files = [
    { id: 'f1', path: 'src/math.js', language: 'js', isTest: false, parseState: 'parsed' },
    { id: 'f2', path: 'src/pricing.js', language: 'js', isTest: false, parseState: 'parsed' },
    { id: 'f3', path: 'src/checkout.ts', language: 'ts', isTest: false, parseState: 'parsed' },
    { id: 'f4', path: 'src/cycleA.js', language: 'js', isTest: false, parseState: 'parsed' },
    { id: 'f5', path: 'src/cycleB.js', language: 'js', isTest: false, parseState: 'parsed' },
    { id: 'f6', path: 'tests/checkout.test.js', language: 'js', isTest: true, parseState: 'parsed' },
    { id: 'f7', path: 'tests/pricing.test.js', language: 'js', isTest: true, parseState: 'parsed' }
  ];

  const edges = [
    { sourceFileId: 'f2', targetFileId: 'f1', kind: 'imports', confidence: 'direct_static' },
    { sourceFileId: 'f3', targetFileId: 'f2', kind: 'imports', confidence: 'direct_static' },
    { sourceFileId: 'f4', targetFileId: 'f5', kind: 'imports', confidence: 'direct_static' },
    { sourceFileId: 'f5', targetFileId: 'f4', kind: 'imports', confidence: 'direct_static' },
    { sourceFileId: 'f6', targetFileId: 'f3', kind: 'test_imports', confidence: 'direct_static' },
    { sourceFileId: 'f7', targetFileId: 'f2', kind: 'test_imports', confidence: 'direct_static' }
  ];

  return {
    snapshot: {
      id: SNAPSHOT_ID,
      contentHash: 'a'.repeat(64),
      parserVersion: '1.0.0-ts-ast',
      state: 'partial'
    },
    files,
    edges,
    issues: [
      {
        id: 'i1',
        fileId: null,
        code: 'DYNAMIC_IMPORT',
        severity: 'warning',
        message: 'Dynamic import() at src/dynamic.js:2:10 is not statically traced'
      }
    ]
  };
}

describe('computeReverseImpact', () => {
  it('computes reverse reachable tests with reason paths and uncertainty', () => {
    const data = createFixtureGraphData();
    const res = computeReverseImpact({
      ...data,
      changedFiles: ['src/math.js']
    });

    expect(res.snapshotHash).toBe('a'.repeat(64));
    expect(res.recommendations.map((r) => r.testPath)).toEqual([
      'tests/checkout.test.js',
      'tests/pricing.test.js'
    ]);
    expect(res.recommendations[0].reasons[0]).toEqual({
      path: ['src/math.js', 'src/pricing.js', 'src/checkout.ts', 'tests/checkout.test.js'],
      edgeKinds: ['imports', 'imports', 'test_imports'],
      steps: [
        { sourcePath: 'src/pricing.js', targetPath: 'src/math.js', kind: 'imports', evidenceLine: null, evidenceColumn: null },
        { sourcePath: 'src/checkout.ts', targetPath: 'src/pricing.js', kind: 'imports', evidenceLine: null, evidenceColumn: null },
        { sourcePath: 'tests/checkout.test.js', targetPath: 'src/checkout.ts', kind: 'test_imports', evidenceLine: null, evidenceColumn: null }
      ]
    });
    expect(res.recommendations[0].uncertainty).toBe('incomplete_context');
    expect(res.layers.map((l) => ({ d: l.distance, files: l.files }))).toEqual([
      { d: 0, files: ['src/math.js'] },
      { d: 1, files: ['src/pricing.js'] },
      { d: 2, files: ['src/checkout.ts', 'tests/pricing.test.js'] },
      { d: 3, files: ['tests/checkout.test.js'] }
    ]);
    expect(res.warnings.length).toBeGreaterThan(0);
    expect(res.advisoryNote.toLowerCase()).toContain('never proves');
  });

  it('terminates on cycles and deduplicates multi-file union deterministically', () => {
    const data = createFixtureGraphData();
    const cycleRes = computeReverseImpact({
      ...data,
      changedFiles: ['src/cycleA.js']
    });
    expect(cycleRes.recommendations).toEqual([]);

    const union1 = computeReverseImpact({
      ...data,
      changedFiles: ['src/pricing.js', 'src/checkout.ts']
    });
    const union2 = computeReverseImpact({
      ...data,
      changedFiles: ['src/checkout.ts', 'src/pricing.js']
    });
    expect(union1).toEqual(union2);
    expect(union1.recommendations.map((r) => r.testPath)).toEqual([
      'tests/checkout.test.js',
      'tests/pricing.test.js'
    ]);
  });

  it('enforces maxTests truncation deterministically', () => {
    const data = createFixtureGraphData();
    const res = computeReverseImpact({
      ...data,
      changedFiles: ['src/math.js'],
      maxTests: 1
    });
    expect(res.truncated).toBe(true);
    expect(res.recommendations).toHaveLength(1);
    expect(res.recommendations[0].testPath).toBe('tests/checkout.test.js');
  });
});

describe('buildBoundedGraph & formatTestPlanExport', () => {
  it('builds bounded graph around focusPath and validates depth', () => {
    const data = createFixtureGraphData();
    const graph = buildBoundedGraph({
      files: data.files,
      edges: data.edges,
      focusPath: 'src/checkout.ts',
      depth: 1
    });
    expect(graph.nodes.map((n) => n.path)).toEqual([
      'src/checkout.ts',
      'src/pricing.js',
      'tests/checkout.test.js'
    ]);
    expect(() =>
      buildBoundedGraph({ files: data.files, edges: data.edges, depth: 9 })
    ).toThrow(/depth/i);
  });

  it('formats text and json exports with hash, reasons, and advisory disclaimer', () => {
    const data = createFixtureGraphData();
    const impactResult = computeReverseImpact({ ...data, changedFiles: ['src/checkout.ts'] });

    const txt = formatTestPlanExport({ snapshot: data.snapshot, impactResult, format: 'text' });
    expect(txt.contentType).toContain('text/plain');
    expect(txt.body).toContain(data.snapshot.contentHash);
    expect(txt.body).toContain('tests/checkout.test.js');
    expect(txt.body).toContain('Advisory Note:');

    const json = formatTestPlanExport({ snapshot: data.snapshot, impactResult, format: 'json' });
    const parsed = JSON.parse(json.body);
    expect(parsed.snapshotHash).toBe(data.snapshot.contentHash);
    expect(parsed.recommendations[0].testPath).toBe('tests/checkout.test.js');
  });
});

describe('impact & export API routes', () => {
  it('serves /impact, /export-test-plan, /graph and returns 404 for out-of-snapshot paths', async () => {
    const data = createFixtureGraphData();
    const app = buildApp({
      store: {
        getSnapshotGraphData: async () => data
      }
    });

    const missing = await app.inject({
      method: 'POST',
      url: `/api/v1/snapshots/${SNAPSHOT_ID}/impact`,
      payload: { changedFiles: ['src/not-in-snapshot.js'] }
    });
    expect(missing.statusCode).toBe(404);

    const impact = await app.inject({
      method: 'POST',
      url: `/api/v1/snapshots/${SNAPSHOT_ID}/impact`,
      payload: { changedFiles: ['src/checkout.ts'] }
    });
    expect(impact.statusCode).toBe(200);
    expect(impact.json().recommendations[0].testPath).toBe('tests/checkout.test.js');

    const exported = await app.inject({
      method: 'POST',
      url: `/api/v1/snapshots/${SNAPSHOT_ID}/export-test-plan`,
      payload: { changedFiles: ['src/checkout.ts'], format: 'text' }
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.body).toContain('tests/checkout.test.js');

    const graphRes = await app.inject({
      method: 'GET',
      url: `/api/v1/snapshots/${SNAPSHOT_ID}/graph?depth=2`
    });
    expect(graphRes.statusCode).toBe(200);
    const graphJson = graphRes.json();
    expect(graphJson.totalNodes).toBe(7);
    expect(graphJson.nodes[0]).toHaveProperty('inDegree');
    expect(graphJson.nodes[0]).toHaveProperty('outDegree');

    await app.close();
  });
});
