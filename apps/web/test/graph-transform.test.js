import { describe, expect, it } from 'vitest';
import {
  buildGraphModel,
  computeNeighborhoodHighlight,
  filterGraphModel,
  searchGraphNodes,
  toCytoscapeElements
} from '../src/graph/transform.js';

function createSampleGraphData() {
  return {
    nodes: [
      { id: '1', path: 'src/math.js', language: 'js', isTest: false, parseState: 'parsed' },
      { id: '2', path: 'src/pricing.js', language: 'js', isTest: false, parseState: 'parsed' },
      { id: '3', path: 'src/dynamic.js', language: 'js', isTest: false, parseState: 'partial' },
      { id: '4', path: 'tests/pricing.test.js', language: 'js', isTest: true, parseState: 'parsed' }
    ],
    edges: [
      { sourcePath: 'src/pricing.js', targetPath: 'src/math.js', kind: 'imports', confidence: 'direct_static' },
      { sourcePath: 'tests/pricing.test.js', targetPath: 'src/pricing.js', kind: 'test_imports', confidence: 'direct_static' },
      { sourcePath: 'src/dynamic.js', targetPath: null, unresolvedSpecifier: './missing.js', kind: 'imports', confidence: 'incomplete_context' }
    ],
    totalNodes: 4,
    totalEdges: 3,
    truncated: false
  };
}

const SAMPLE_IMPACT = {
  changedFiles: ['src/math.js'],
  recommendations: [
    {
      testPath: 'tests/pricing.test.js',
      uncertainty: 'incomplete_context',
      reasons: [
        {
          path: ['src/math.js', 'src/pricing.js', 'tests/pricing.test.js'],
          edgeKinds: ['imports', 'test_imports']
        }
      ]
    }
  ]
};

describe('graph transform & Cytoscape mapping', () => {
  it('maps nodes and edges with stable IDs, degrees, impact categories, and unresolved counts', () => {
    const model = buildGraphModel(createSampleGraphData(), SAMPLE_IMPACT);
    expect(model.nodes).toHaveLength(4);
    expect(model.edges).toHaveLength(2); // unresolved edge is not turned into a fake target node
    expect(model.unresolvedCount).toBe(1);

    const math = model.nodes.find((n) => n.id === 'src/math.js');
    const pricing = model.nodes.find((n) => n.id === 'src/pricing.js');
    const dyn = model.nodes.find((n) => n.id === 'src/dynamic.js');
    const testNode = model.nodes.find((n) => n.id === 'tests/pricing.test.js');

    expect(math.impactCategory).toBe('modified');
    expect(math.inDegree).toBe(1);
    expect(pricing.impactCategory).toBe('affected');
    expect(pricing.associatedTests).toEqual(['tests/pricing.test.js']);
    expect(testNode.impactCategory).toBe('recommended_test');
    expect(dyn.unresolvedCount).toBe(1);

    const elements = toCytoscapeElements(model);
    expect(elements).toHaveLength(6);
    expect(elements.filter((e) => e.group === 'edges')[0].data.isImpactEdge).toBe(true);
  });

  it('filters nodes and edges without mutating the underlying model', () => {
    const model = buildGraphModel(createSampleGraphData(), SAMPLE_IMPACT);

    const noTests = filterGraphModel(model, { showTests: false });
    expect(noTests.nodes.map((n) => n.id)).not.toContain('tests/pricing.test.js');
    expect(noTests.edges).toHaveLength(1);
    expect(model.nodes).toHaveLength(4);

    const impactedOnly = filterGraphModel(model, { impactedOnly: true });
    expect(impactedOnly.nodes.map((n) => n.id)).toEqual([
      'src/math.js',
      'src/pricing.js',
      'tests/pricing.test.js'
    ]);

    const uncertainOnly = filterGraphModel(model, { uncertainOnly: true });
    expect(uncertainOnly.nodes.map((n) => n.id)).toEqual(['src/dynamic.js']);
  });

  it('computes neighborhood highlights for dependencies, dependents, tests, and paths', () => {
    const model = buildGraphModel(createSampleGraphData(), SAMPLE_IMPACT);

    const deps = computeNeighborhoodHighlight(model, 'src/pricing.js', 'dependencies');
    expect(Array.from(deps.highlightedNodeIds).sort()).toEqual(['src/math.js', 'src/pricing.js']);

    const dependents = computeNeighborhoodHighlight(model, 'src/pricing.js', 'dependents');
    expect(Array.from(dependents.highlightedNodeIds).sort()).toEqual([
      'src/pricing.js',
      'tests/pricing.test.js'
    ]);

    const paths = computeNeighborhoodHighlight(
      model,
      'tests/pricing.test.js',
      'paths',
      SAMPLE_IMPACT.recommendations[0].reasons[0].path
    );
    expect(paths.highlightedNodeIds.size).toBe(3);
    expect(paths.highlightedEdgeIds.size).toBe(2);
  });

  it('searches nodes by file name, path, and extension', () => {
    const model = buildGraphModel(createSampleGraphData(), SAMPLE_IMPACT);
    expect(searchGraphNodes(model.nodes, 'math').map((n) => n.id)).toEqual(['src/math.js']);
    expect(searchGraphNodes(model.nodes, '.js')).toHaveLength(4);
    expect(searchGraphNodes(model.nodes, 'nonexistent')).toEqual([]);
  });
});
