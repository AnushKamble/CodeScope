import {
  ADVISORY_DISCLAIMER,
  IMPORT_LIMITS,
  badRequest,
  conflict,
  notFound
} from '@patchwork/contracts';

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function computeReverseImpact({
  snapshot,
  files,
  edges,
  issues = [],
  changedFiles,
  maxTests = IMPORT_LIMITS.maxImpactTests
}) {
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) {
    throw badRequest('changedFiles must be a non-empty array of relative paths');
  }

  const boundedMaxTests = Math.min(
    Math.max(Number(maxTests) || IMPORT_LIMITS.maxImpactTests, 1),
    IMPORT_LIMITS.maxImpactTests
  );

  const fileByPath = new Map();
  const fileById = new Map();
  const inDegree = new Map();
  const outDegree = new Map();
  for (const file of files) {
    fileByPath.set(file.path, file);
    fileById.set(file.id, file);
    inDegree.set(file.id, 0);
    outDegree.set(file.id, 0);
  }
  for (const edge of edges) {
    if (edge.targetFileId && fileById.has(edge.sourceFileId) && fileById.has(edge.targetFileId)) {
      outDegree.set(edge.sourceFileId, (outDegree.get(edge.sourceFileId) || 0) + 1);
      inDegree.set(edge.targetFileId, (inDegree.get(edge.targetFileId) || 0) + 1);
    }
  }

  const uniqueChanged = Array.from(
    new Set(
      changedFiles.map((p) => {
        if (typeof p !== 'string' || p.trim().length === 0) {
          throw badRequest('Each changedFiles entry must be a non-empty string');
        }
        return p.trim();
      })
    )
  ).sort(compareStrings);

  for (const relPath of uniqueChanged) {
    if (!fileByPath.has(relPath)) {
      throw notFound(`Changed file "${relPath}" does not exist in snapshot`);
    }
  }

  // Build reverse adjacency list: targetFileId -> incoming edges sorted deterministically
  const reverseAdj = new Map();
  for (const edge of edges) {
    if (!edge.targetFileId) continue;
    const source = fileById.get(edge.sourceFileId);
    if (!source) continue;
    if (!reverseAdj.has(edge.targetFileId)) {
      reverseAdj.set(edge.targetFileId, []);
    }
    reverseAdj.get(edge.targetFileId).push({
      sourceFile: source,
      kind: edge.kind,
      confidence: edge.confidence,
      evidenceLine: edge.evidenceLine ?? null,
      evidenceColumn: edge.evidenceColumn ?? null
    });
  }

  for (const list of reverseAdj.values()) {
    list.sort((a, b) => compareStrings(a.sourceFile.path, b.sourceFile.path) || compareStrings(a.kind, b.kind));
  }

  const warnings = [];
  if (snapshot.state === 'partial' || snapshot.state === 'failed') {
    warnings.push(
      `Snapshot state is "${snapshot.state}"; static analysis coverage is incomplete and may miss impacted tests.`
    );
  }
  const warningIssueCount = issues.filter((i) => i.severity === 'warning' || i.severity === 'error').length;
  if (warningIssueCount > 0) {
    warnings.push(
      `${warningIssueCount} parse/unresolved/dynamic-import issue(s) recorded; affected runtime dependencies are not statically traced.`
    );
  }
  if (snapshot.state === 'queued' || snapshot.state === 'running') {
    warnings.push(`Snapshot indexing is currently "${snapshot.state}"; results may be incomplete.`);
  }

  // Map testPath -> array of reason objects
  const reasonsByTest = new Map();
  const minDistanceByPath = new Map();
  const layerEdgesByDist = new Map();

  for (const startPath of uniqueChanged) {
    const startFile = fileByPath.get(startPath);
    const visited = new Set([startFile.id]);
    minDistanceByPath.set(startFile.path, 0);
    const queue = [
      {
        file: startFile,
        path: [startFile.path],
        edgeKinds: [],
        steps: [],
        distance: 0
      }
    ];

    if (startFile.isTest) {
      if (!reasonsByTest.has(startFile.path)) {
        reasonsByTest.set(startFile.path, []);
      }
      reasonsByTest.get(startFile.path).push({
        path: [startFile.path],
        edgeKinds: ['direct_change'],
        steps: []
      });
    }

    while (queue.length > 0) {
      const current = queue.shift();
      const incoming = reverseAdj.get(current.file.id) || [];

      for (const edge of incoming) {
        const nextFile = edge.sourceFile;
        const nextPath = [...current.path, nextFile.path];
        const nextKinds = [...current.edgeKinds, edge.kind];
        const nextSteps = [
          ...current.steps,
          {
            sourcePath: nextFile.path,
            targetPath: current.file.path,
            kind: edge.kind,
            evidenceLine: edge.evidenceLine,
            evidenceColumn: edge.evidenceColumn
          }
        ];
        const nextDist = current.distance + 1;

        const prevDist = minDistanceByPath.get(nextFile.path);
        if (prevDist === undefined || nextDist < prevDist) {
          minDistanceByPath.set(nextFile.path, nextDist);
        }
        if (!layerEdgesByDist.has(nextDist)) {
          layerEdgesByDist.set(nextDist, new Map());
        }
        const edgeKey = `${nextFile.path}->${current.file.path}:${edge.kind}`;
        layerEdgesByDist.get(nextDist).set(edgeKey, {
          sourcePath: nextFile.path,
          targetPath: current.file.path,
          kind: edge.kind
        });

        if (nextFile.isTest) {
          if (!reasonsByTest.has(nextFile.path)) {
            reasonsByTest.set(nextFile.path, []);
          }
          reasonsByTest.get(nextFile.path).push({
            path: nextPath,
            edgeKinds: nextKinds,
            steps: nextSteps
          });
        }

        if (!visited.has(nextFile.id)) {
          visited.add(nextFile.id);
          queue.push({
            file: nextFile,
            path: nextPath,
            edgeKinds: nextKinds,
            steps: nextSteps,
            distance: nextDist
          });
        }
      }
    }
  }

  const maxDist = Math.max(0, ...Array.from(minDistanceByPath.values()));
  const layers = [];
  for (let d = 0; d <= maxDist; d += 1) {
    const filesAtDist = [];
    const testsAtDist = [];
    for (const [p, dist] of minDistanceByPath.entries()) {
      if (dist === d) {
        filesAtDist.push(p);
        if (fileByPath.get(p)?.isTest) testsAtDist.push(p);
      }
    }
    filesAtDist.sort(compareStrings);
    testsAtDist.sort(compareStrings);
    const edgesAtDist = layerEdgesByDist.has(d)
      ? Array.from(layerEdgesByDist.get(d).values()).sort((a, b) =>
          compareStrings(a.sourcePath, b.sourcePath) || compareStrings(a.targetPath, b.targetPath)
        )
      : [];
    layers.push({
      distance: d,
      files: filesAtDist,
      tests: testsAtDist,
      edges: edgesAtDist
    });
  }

  const allTestPaths = Array.from(reasonsByTest.keys()).sort(compareStrings);
  const truncated = allTestPaths.length > boundedMaxTests;
  const selectedPaths = allTestPaths.slice(0, boundedMaxTests);
  const uncertainty = warnings.length > 0 ? 'incomplete_context' : 'direct_static';

  const recommendations = selectedPaths.map((testPath) => {
    const reasons = reasonsByTest.get(testPath).sort((a, b) =>
      compareStrings(a.path.join(' -> '), b.path.join(' -> '))
    );
    return {
      testPath,
      reasons,
      uncertainty
    };
  });

  return {
    snapshotHash: snapshot.contentHash,
    changedFiles: uniqueChanged,
    recommendations,
    layers,
    warnings,
    truncated,
    advisoryNote: ADVISORY_DISCLAIMER
  };
}

export function buildBoundedGraph({ files, edges, focusPath = null, depth = 2, maxNodes = 200 }) {
  const safeDepth = Number(depth);
  if (!Number.isInteger(safeDepth) || safeDepth < 1 || safeDepth > IMPORT_LIMITS.maxGraphDepth) {
    throw badRequest(`depth must be an integer between 1 and ${IMPORT_LIMITS.maxGraphDepth}`);
  }

  const fileByPath = new Map();
  const fileById = new Map();
  const inDegree = new Map();
  const outDegree = new Map();
  for (const file of files) {
    fileByPath.set(file.path, file);
    fileById.set(file.id, file);
    inDegree.set(file.id, 0);
    outDegree.set(file.id, 0);
  }
  for (const edge of edges) {
    if (edge.targetFileId && fileById.has(edge.sourceFileId) && fileById.has(edge.targetFileId)) {
      outDegree.set(edge.sourceFileId, (outDegree.get(edge.sourceFileId) || 0) + 1);
      inDegree.set(edge.targetFileId, (inDegree.get(edge.targetFileId) || 0) + 1);
    }
  }

  let selectedIds = new Set();
  let truncated = false;

  if (focusPath) {
    const root = fileByPath.get(focusPath);
    if (!root) {
      throw notFound(`Path "${focusPath}" does not exist in snapshot`);
    }

    const adj = new Map();
    for (const edge of edges) {
      if (!edge.targetFileId) continue;
      if (!adj.has(edge.sourceFileId)) adj.set(edge.sourceFileId, []);
      if (!adj.has(edge.targetFileId)) adj.set(edge.targetFileId, []);
      adj.get(edge.sourceFileId).push(edge.targetFileId);
      adj.get(edge.targetFileId).push(edge.sourceFileId);
    }

    selectedIds.add(root.id);
    const queue = [{ id: root.id, dist: 0 }];
    while (queue.length > 0) {
      const { id, dist } = queue.shift();
      if (dist >= safeDepth) continue;
      const neighbors = (adj.get(id) || []).slice().sort((a, b) =>
        compareStrings(fileById.get(a)?.path || '', fileById.get(b)?.path || '')
      );
      for (const nextId of neighbors) {
        if (!selectedIds.has(nextId)) {
          if (selectedIds.size >= maxNodes) {
            truncated = true;
            break;
          }
          selectedIds.add(nextId);
          queue.push({ id: nextId, dist: dist + 1 });
        }
      }
      if (truncated) break;
    }
  } else {
    const sortedFiles = [...files].sort((a, b) => compareStrings(a.path, b.path));
    if (sortedFiles.length > maxNodes) {
      truncated = true;
    }
    for (const f of sortedFiles.slice(0, maxNodes)) {
      selectedIds.add(f.id);
    }
  }

  const nodes = Array.from(selectedIds)
    .map((id) => fileById.get(id))
    .filter(Boolean)
    .sort((a, b) => compareStrings(a.path, b.path))
    .map((f) => {
      const lastSlash = f.path.lastIndexOf('/');
      const fileName = lastSlash >= 0 ? f.path.slice(lastSlash + 1) : f.path;
      const dotIdx = fileName.lastIndexOf('.');
      const extension = dotIdx >= 0 ? fileName.slice(dotIdx) : '';
      return {
        id: f.id,
        path: f.path,
        fileName,
        extension,
        language: f.language,
        isTest: f.isTest,
        parseState: f.parseState,
        inDegree: inDegree.get(f.id) || 0,
        outDegree: outDegree.get(f.id) || 0
      };
    });

  const graphEdges = edges
    .filter((e) => selectedIds.has(e.sourceFileId) && (!e.targetFileId || selectedIds.has(e.targetFileId)))
    .map((e) => ({
      id: e.id || `${e.sourceFileId}->${e.targetFileId || e.unresolvedSpecifier}:${e.kind}`,
      sourceFileId: e.sourceFileId,
      targetFileId: e.targetFileId ?? null,
      sourcePath: fileById.get(e.sourceFileId)?.path || null,
      targetPath: e.targetFileId ? fileById.get(e.targetFileId)?.path || null : null,
      unresolvedSpecifier: e.unresolvedSpecifier ?? null,
      kind: e.kind,
      confidence: e.confidence,
      evidenceLine: e.evidenceLine ?? null,
      evidenceColumn: e.evidenceColumn ?? null
    }))
    .sort(
      (a, b) =>
        compareStrings(a.sourcePath || '', b.sourcePath || '') ||
        compareStrings(a.targetPath || a.unresolvedSpecifier || '', b.targetPath || b.unresolvedSpecifier || '')
    );

  return {
    nodes,
    edges: graphEdges,
    totalNodes: files.length,
    totalEdges: edges.length,
    truncated
  };
}

export function formatTestPlanExport({ snapshot, impactResult, format = 'text' }) {
  if (format !== 'text' && format !== 'json') {
    throw badRequest('format must be "text" or "json"');
  }

  if (format === 'json') {
    return {
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(
        {
          snapshotId: snapshot.id,
          snapshotHash: impactResult.snapshotHash,
          parserVersion: snapshot.parserVersion,
          snapshotState: snapshot.state,
          advisoryNote: impactResult.advisoryNote,
          warnings: impactResult.warnings,
          changedFiles: impactResult.changedFiles,
          recommendations: impactResult.recommendations,
          truncated: impactResult.truncated
        },
        null,
        2
      )
    };
  }

  const lines = [
    'CodeScope Advisory Test Plan',
    `Snapshot ID: ${snapshot.id}`,
    `Snapshot Hash: ${impactResult.snapshotHash}`,
    `Parser Version: ${snapshot.parserVersion}`,
    `Snapshot State: ${snapshot.state}`,
    `Advisory Note: ${impactResult.advisoryNote}`,
    ''
  ];

  if (impactResult.warnings.length > 0) {
    lines.push('Warnings:');
    for (const w of impactResult.warnings) {
      lines.push(`- ${w}`);
    }
    lines.push('');
  }

  lines.push('Changed Files:');
  for (const cf of impactResult.changedFiles) {
    lines.push(`- ${cf}`);
  }
  lines.push('');

  lines.push(`Recommended Tests (${impactResult.recommendations.length}${impactResult.truncated ? ', truncated' : ''}):`);
  if (impactResult.recommendations.length === 0) {
    lines.push('- (none found via static import reachability; analysis may be incomplete)');
  } else {
    for (const rec of impactResult.recommendations) {
      lines.push(`- ${rec.testPath} [${rec.uncertainty}]`);
      for (const reason of rec.reasons) {
        lines.push(`    path: ${reason.path.join(' <- ')} (${reason.edgeKinds.join(', ')})`);
      }
    }
  }

  return {
    contentType: 'text/plain; charset=utf-8',
    body: `${lines.join('\n')}\n`
  };
}

export function compareSnapshots(baseData, targetData) {
  if (baseData.snapshot.repositoryId !== targetData.snapshot.repositoryId) {
    throw conflict('Cannot compare snapshots from different repositories');
  }

  const baseFiles = new Map(baseData.files.map((f) => [f.path, f]));
  const targetFiles = new Map(targetData.files.map((f) => [f.path, f]));

  const addedFiles = [];
  const removedFiles = [];
  const changedFiles = [];

  for (const [p, tf] of targetFiles.entries()) {
    const bf = baseFiles.get(p);
    if (!bf) {
      addedFiles.push(p);
    } else if (bf.contentHash && tf.contentHash && bf.contentHash !== tf.contentHash) {
      changedFiles.push({ path: p, oldHash: bf.contentHash, newHash: tf.contentHash });
    }
  }
  for (const p of baseFiles.keys()) {
    if (!targetFiles.has(p)) {
      removedFiles.push(p);
    }
  }

  addedFiles.sort(compareStrings);
  removedFiles.sort(compareStrings);
  changedFiles.sort((a, b) => compareStrings(a.path, b.path));

  function edgeKeySet(data) {
    const byId = new Map(data.files.map((f) => [f.id, f.path]));
    const map = new Map();
    for (const e of data.edges) {
      if (!e.targetFileId) continue;
      const src = byId.get(e.sourceFileId);
      const tgt = byId.get(e.targetFileId);
      if (!src || !tgt) continue;
      const key = `${src}->${tgt}:${e.kind}`;
      map.set(key, { sourcePath: src, targetPath: tgt, kind: e.kind });
    }
    return map;
  }

  const baseEdges = edgeKeySet(baseData);
  const targetEdges = edgeKeySet(targetData);
  const addedEdges = [];
  const removedEdges = [];

  for (const [k, v] of targetEdges.entries()) {
    if (!baseEdges.has(k)) addedEdges.push(v);
  }
  for (const [k, v] of baseEdges.entries()) {
    if (!targetEdges.has(k)) removedEdges.push(v);
  }
  addedEdges.sort((a, b) => compareStrings(a.sourcePath, b.sourcePath) || compareStrings(a.targetPath, b.targetPath));
  removedEdges.sort((a, b) => compareStrings(a.sourcePath, b.sourcePath) || compareStrings(a.targetPath, b.targetPath));

  function issueKeySet(data) {
    const byId = new Map(data.files.map((f) => [f.id, f.path]));
    const map = new Map();
    for (const i of data.issues || []) {
      const fp = i.fileId ? byId.get(i.fileId) || null : null;
      const key = `${fp || ''}:${i.code}:${i.message}`;
      map.set(key, { filePath: fp, code: i.code, severity: i.severity, message: i.message });
    }
    return map;
  }

  const baseIssues = issueKeySet(baseData);
  const targetIssues = issueKeySet(targetData);
  const addedIssues = [];
  const resolvedIssues = [];

  for (const [k, v] of targetIssues.entries()) {
    if (!baseIssues.has(k)) addedIssues.push(v);
  }
  for (const [k, v] of baseIssues.entries()) {
    if (!targetIssues.has(k)) resolvedIssues.push(v);
  }

  const parserVersionMismatch =
    baseData.snapshot.parserVersion !== targetData.snapshot.parserVersion;

  return {
    baseSnapshotId: baseData.snapshot.id,
    targetSnapshotId: targetData.snapshot.id,
    parserVersionMismatch,
    warnings: parserVersionMismatch
      ? [
          `Parser version changed from ${baseData.snapshot.parserVersion} to ${targetData.snapshot.parserVersion}; edge differences may reflect parser changes.`
        ]
      : [],
    files: { added: addedFiles, removed: removedFiles, changed: changedFiles },
    edges: { added: addedEdges, removed: removedEdges },
    issues: { added: addedIssues, resolved: resolvedIssues }
  };
}
