export const DEFAULT_GRAPH_FILTERS = Object.freeze({
  showSource: true,
  showTests: true,
  showImports: true,
  showTestImports: true,
  impactedOnly: false,
  uncertainOnly: false
});

function extractFileMeta(posixPath) {
  const lastSlash = posixPath.lastIndexOf('/');
  const fileName = lastSlash >= 0 ? posixPath.slice(lastSlash + 1) : posixPath;
  const dotIdx = fileName.lastIndexOf('.');
  const extension = dotIdx >= 0 ? fileName.slice(dotIdx) : '';
  return { fileName, extension };
}

export function buildGraphModel(graphData, impactResult = null) {
  const rawNodes = graphData?.nodes || [];
  const rawEdges = graphData?.edges || [];

  const modifiedSet = new Set(impactResult?.changedFiles || []);
  const recommendedTestSet = new Set(
    (impactResult?.recommendations || []).map((r) => r.testPath)
  );
  const affectedSet = new Set();
  const impactEdgePairs = new Set();

  for (const rec of impactResult?.recommendations || []) {
    for (const reason of rec.reasons || []) {
      const p = reason.path || [];
      for (let i = 0; i < p.length; i += 1) {
        const nodePath = p[i];
        if (!modifiedSet.has(nodePath) && !recommendedTestSet.has(nodePath)) {
          affectedSet.add(nodePath);
        }
        if (i + 1 < p.length) {
          // reason.path goes [changed -> ... -> test]; import edge goes [importer -> imported]
          impactEdgePairs.add(`${p[i + 1]}->${p[i]}`);
        }
      }
    }
  }

  const nodeMap = new Map();
  const unresolvedBySource = new Map();
  const directTestImporters = new Map();
  const inDegree = new Map();
  const outDegree = new Map();

  for (const edge of rawEdges) {
    if (!edge.sourcePath) continue;
    if (!edge.targetPath) {
      if (!unresolvedBySource.has(edge.sourcePath)) {
        unresolvedBySource.set(edge.sourcePath, []);
      }
      unresolvedBySource.get(edge.sourcePath).push({
        specifier: edge.unresolvedSpecifier,
        kind: edge.kind,
        evidenceLine: edge.evidenceLine ?? null,
        evidenceColumn: edge.evidenceColumn ?? null
      });
      continue;
    }
    outDegree.set(edge.sourcePath, (outDegree.get(edge.sourcePath) || 0) + 1);
    inDegree.set(edge.targetPath, (inDegree.get(edge.targetPath) || 0) + 1);
  }

  for (const n of rawNodes) {
    if (nodeMap.has(n.path)) continue;
    const { fileName, extension } = extractFileMeta(n.path);
    let impactCategory = 'none';
    if (modifiedSet.has(n.path)) {
      impactCategory = 'modified';
    } else if (recommendedTestSet.has(n.path)) {
      impactCategory = 'recommended_test';
    } else if (affectedSet.has(n.path)) {
      impactCategory = 'affected';
    }

    const unresolvedList = unresolvedBySource.get(n.path) || [];
    nodeMap.set(n.path, {
      id: n.path,
      backendId: n.id,
      path: n.path,
      fileName: n.fileName || fileName,
      extension: n.extension ?? extension,
      language: n.language,
      isTest: Boolean(n.isTest),
      parseState: n.parseState || 'parsed',
      inDegree: n.inDegree ?? (inDegree.get(n.path) || 0),
      outDegree: n.outDegree ?? (outDegree.get(n.path) || 0),
      unresolvedImports: unresolvedList,
      unresolvedCount: unresolvedList.length,
      impactCategory,
      associatedTests: []
    });
  }

  for (const edge of rawEdges) {
    if (edge.targetPath && edge.kind === 'test_imports' && nodeMap.has(edge.targetPath)) {
      if (!directTestImporters.has(edge.targetPath)) {
        directTestImporters.set(edge.targetPath, new Set());
      }
      directTestImporters.get(edge.targetPath).add(edge.sourcePath);
    }
  }

  for (const [nodePath, node] of nodeMap.entries()) {
    const tests = new Set(directTestImporters.get(nodePath) || []);
    for (const rec of impactResult?.recommendations || []) {
      if (rec.reasons?.some((r) => r.path?.includes(nodePath))) {
        tests.add(rec.testPath);
      }
    }
    node.associatedTests = Array.from(tests).sort();
  }

  const edgeMap = new Map();
  for (const edge of rawEdges) {
    if (!edge.sourcePath || !edge.targetPath) continue;
    if (!nodeMap.has(edge.sourcePath) || !nodeMap.has(edge.targetPath)) continue;
    const edgeId = `${edge.sourcePath}->${edge.targetPath}:${edge.kind}`;
    if (edgeMap.has(edgeId)) continue;
    edgeMap.set(edgeId, {
      id: edgeId,
      source: edge.sourcePath,
      target: edge.targetPath,
      kind: edge.kind,
      confidence: edge.confidence || 'direct_static',
      evidenceLine: edge.evidenceLine ?? null,
      evidenceColumn: edge.evidenceColumn ?? null,
      isImpactEdge: impactEdgePairs.has(`${edge.sourcePath}->${edge.targetPath}`)
    });
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges: Array.from(edgeMap.values()),
    unresolvedCount: Array.from(unresolvedBySource.values()).reduce((s, list) => s + list.length, 0),
    totalNodes: graphData?.totalNodes ?? nodeMap.size,
    totalEdges: graphData?.totalEdges ?? rawEdges.length,
    truncated: Boolean(graphData?.truncated)
  };
}

export function filterGraphModel(model, filters = DEFAULT_GRAPH_FILTERS) {
  const f = { ...DEFAULT_GRAPH_FILTERS, ...filters };

  const visibleNodes = model.nodes.filter((node) => {
    if (node.isTest && !f.showTests) return false;
    if (!node.isTest && !f.showSource) return false;
    if (f.impactedOnly && node.impactCategory === 'none') return false;
    if (f.uncertainOnly && node.parseState === 'parsed' && node.unresolvedCount === 0) {
      return false;
    }
    return true;
  });

  const visibleIds = new Set(visibleNodes.map((n) => n.id));
  const visibleEdges = model.edges.filter((edge) => {
    if (!visibleIds.has(edge.source) || !visibleIds.has(edge.target)) return false;
    if (edge.kind === 'imports' && !f.showImports) return false;
    if (edge.kind === 'test_imports' && !f.showTestImports) return false;
    if (f.uncertainOnly && edge.confidence === 'direct_static') return false;
    return true;
  });

  return {
    nodes: visibleNodes,
    edges: visibleEdges
  };
}

export function toCytoscapeElements(filteredModel) {
  const nodes = filteredModel.nodes.map((node) => ({
    group: 'nodes',
    data: {
      id: node.id,
      label: node.fileName,
      path: node.path,
      fileName: node.fileName,
      extension: node.extension,
      language: node.language,
      isTest: node.isTest,
      parseState: node.parseState,
      inDegree: node.inDegree,
      outDegree: node.outDegree,
      unresolvedCount: node.unresolvedCount,
      impactCategory: node.impactCategory
    }
  }));

  const edges = filteredModel.edges.map((edge) => ({
    group: 'edges',
    data: {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      kind: edge.kind,
      confidence: edge.confidence,
      evidenceLine: edge.evidenceLine,
      evidenceColumn: edge.evidenceColumn,
      isImpactEdge: edge.isImpactEdge
    }
  }));

  return [...nodes, ...edges];
}

export function computeNeighborhoodHighlight(model, selectedPath, mode = 'all', activeReasonPath = null) {
  const highlightedNodeIds = new Set();
  const highlightedEdgeIds = new Set();

  if (mode === 'paths' && Array.isArray(activeReasonPath) && activeReasonPath.length > 0) {
    for (const p of activeReasonPath) {
      highlightedNodeIds.add(p);
    }
    for (let i = 0; i + 1 < activeReasonPath.length; i += 1) {
      const importer = activeReasonPath[i + 1];
      const imported = activeReasonPath[i];
      for (const edge of model.edges) {
        if (edge.source === importer && edge.target === imported) {
          highlightedEdgeIds.add(edge.id);
        }
      }
    }
    return { highlightedNodeIds, highlightedEdgeIds };
  }

  if (!selectedPath) {
    return { highlightedNodeIds, highlightedEdgeIds };
  }

  highlightedNodeIds.add(selectedPath);
  const nodeById = new Map(model.nodes.map((n) => [n.id, n]));

  for (const edge of model.edges) {
    const isOutgoing = edge.source === selectedPath;
    const isIncoming = edge.target === selectedPath;
    if (!isOutgoing && !isIncoming) continue;

    if (mode === 'dependencies' && !isOutgoing) continue;
    if (mode === 'dependents' && !isIncoming) continue;
    if (mode === 'tests') {
      const otherId = isOutgoing ? edge.target : edge.source;
      const otherNode = nodeById.get(otherId);
      if (!otherNode?.isTest) continue;
    }

    highlightedEdgeIds.add(edge.id);
    highlightedNodeIds.add(edge.source);
    highlightedNodeIds.add(edge.target);
  }

  return { highlightedNodeIds, highlightedEdgeIds };
}

export function searchGraphNodes(nodes, query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];
  return nodes
    .filter(
      (n) =>
        n.path.toLowerCase().includes(q) ||
        n.fileName.toLowerCase().includes(q) ||
        n.extension.toLowerCase().includes(q)
    )
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
