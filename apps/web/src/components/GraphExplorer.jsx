import { useEffect, useMemo, useRef, useState } from 'react';
import cytoscape from 'cytoscape';
import { ADVISORY_DISCLAIMER } from '@patchwork/contracts/constants';
import {
  DEFAULT_GRAPH_FILTERS,
  buildGraphModel,
  computeNeighborhoodHighlight,
  filterGraphModel,
  searchGraphNodes,
  toCytoscapeElements
} from '../graph/transform.js';

const CYTOSCAPE_STYLESHEET = [
  {
    selector: 'node',
    style: {
      label: 'data(label)',
      'font-size': 10,
      'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace',
      color: '#e2e8f0',
      'text-outline-color': '#080c14',
      'text-outline-width': 2,
      'text-valign': 'bottom',
      'text-margin-y': 6,
      'text-max-width': 110,
      'text-wrap': 'ellipsis',
      'background-color': '#3b82f6',
      'border-width': 2,
      'border-color': '#93c5fd',
      width: 28,
      height: 28,
      shape: 'ellipse'
    }
  },
  {
    selector: 'node[?isTest]',
    style: {
      shape: 'diamond',
      'background-color': '#10b981',
      'border-color': '#6ee7b7'
    }
  },
  {
    selector: 'node[impactCategory = "modified"]',
    style: {
      'background-color': '#ef4444',
      'border-color': '#fecaca',
      'border-width': 3,
      width: 34,
      height: 34
    }
  },
  {
    selector: 'node[impactCategory = "affected"]',
    style: {
      'background-color': '#f59e0b',
      'border-color': '#fde68a',
      'border-width': 3
    }
  },
  {
    selector: 'node[impactCategory = "recommended_test"]',
    style: {
      shape: 'diamond',
      'background-color': '#8b5cf6',
      'border-color': '#ddd6fe',
      'border-width': 3,
      width: 34,
      height: 34
    }
  },
  {
    selector: 'edge',
    style: {
      width: 1.75,
      'line-color': '#475569',
      'target-arrow-color': '#64748b',
      'target-arrow-shape': 'triangle',
      'curve-style': 'bezier',
      'arrow-scale': 0.9
    }
  },
  {
    selector: 'edge[kind = "test_imports"]',
    style: {
      'line-style': 'dashed',
      'line-color': '#10b981',
      'target-arrow-color': '#10b981'
    }
  },
  {
    selector: 'edge[?isImpactEdge]',
    style: {
      width: 2.75,
      'line-color': '#f59e0b',
      'target-arrow-color': '#fbbf24'
    }
  },
  {
    selector: '.dimmed',
    style: {
      opacity: 0.16
    }
  },
  {
    selector: 'node.highlighted',
    style: {
      opacity: 1,
      'border-width': 3,
      'border-color': '#a5b4fc'
    }
  },
  {
    selector: 'node.selected-node',
    style: {
      opacity: 1,
      'border-width': 4,
      'border-color': '#ffffff',
      'font-weight': 'bold'
    }
  },
  {
    selector: 'edge.highlighted',
    style: {
      opacity: 1,
      width: 3,
      'line-color': '#818cf8',
      'target-arrow-color': '#a5b4fc'
    }
  }
];

function getLayoutOptions(layoutName) {
  if (layoutName === 'cose') {
    return {
      name: 'cose',
      animate: false,
      randomize: false,
      nodeRepulsion: 9000,
      nodeDimensionsIncludeLabels: true
    };
  }
  if (layoutName === 'concentric') {
    return {
      name: 'concentric',
      animate: false,
      minNodeSpacing: 45,
      nodeDimensionsIncludeLabels: true
    };
  }
  return {
    name: 'breadthfirst',
    directed: true,
    animate: false,
    spacingFactor: 1.5,
    padding: 36,
    nodeDimensionsIncludeLabels: true
  };
}

export function GraphExplorer({ graphData, impactResult, loading, errorMsg, snapshotState }) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);

  const [filters, setFilters] = useState(DEFAULT_GRAPH_FILTERS);
  const [searchQuery, setSearchQuery] = useState('');
  const [layoutName, setLayoutName] = useState('breadthfirst');
  const [selectedPath, setSelectedPath] = useState(null);
  const [selectedEdge, setSelectedEdge] = useState(null);
  const [hoverInfo, setHoverInfo] = useState(null);
  const [neighborhoodMode, setNeighborhoodMode] = useState('all');
  const [activeRecTest, setActiveRecTest] = useState(null);
  const [activeReasonIdx, setActiveReasonIdx] = useState(0);

  const model = useMemo(() => buildGraphModel(graphData, impactResult), [graphData, impactResult]);
  const filteredModel = useMemo(() => filterGraphModel(model, filters), [model, filters]);
  const searchMatches = useMemo(() => searchGraphNodes(model.nodes, searchQuery), [model.nodes, searchQuery]);

  const selectedNode = useMemo(
    () => model.nodes.find((n) => n.path === selectedPath) || null,
    [model.nodes, selectedPath]
  );

  const selectedNeighbors = useMemo(() => {
    if (!selectedPath) return { dependencies: [], dependents: [] };
    const dependencies = [];
    const dependents = [];
    for (const edge of model.edges) {
      if (edge.source === selectedPath) dependencies.push({ path: edge.target, kind: edge.kind });
      if (edge.target === selectedPath) dependents.push({ path: edge.source, kind: edge.kind });
    }
    return { dependencies, dependents };
  }, [model.edges, selectedPath]);

  const activeRecommendation = useMemo(() => {
    if (!impactResult || !activeRecTest) return null;
    return impactResult.recommendations.find((r) => r.testPath === activeRecTest) || null;
  }, [impactResult, activeRecTest]);

  // Initialize Cytoscape once
  useEffect(() => {
    if (!containerRef.current) return undefined;

    const cy = cytoscape({
      container: containerRef.current,
      elements: [],
      style: CYTOSCAPE_STYLESHEET,
      minZoom: 0.2,
      maxZoom: 3,
      wheelSensitivity: 0.2
    });

    const handleNodeTap = (evt) => {
      const nodePath = evt.target.id();
      setSelectedEdge(null);
      setSelectedPath(nodePath);
      setActiveRecTest(null);
      setNeighborhoodMode('all');
    };

    const handleEdgeTap = (evt) => {
      const data = evt.target.data();
      setSelectedPath(null);
      setActiveRecTest(null);
      setSelectedEdge({
        id: data.id,
        source: data.source,
        target: data.target,
        kind: data.kind,
        confidence: data.confidence,
        evidenceLine: data.evidenceLine,
        evidenceColumn: data.evidenceColumn
      });
    };

    const handleBgTap = (evt) => {
      if (evt.target === cy) {
        setSelectedPath(null);
        setSelectedEdge(null);
        setActiveRecTest(null);
      }
    };

    const handleMouseOver = (evt) => {
      const data = evt.target.data();
      if (evt.target.isNode()) {
        setHoverInfo(`${data.path} (${data.isTest ? 'test' : 'source'} · in:${data.inDegree} out:${data.outDegree})`);
      } else {
        setHoverInfo(`${data.source} -> ${data.target} [${data.kind}]`);
      }
    };

    const handleMouseOut = () => {
      setHoverInfo(null);
    };

    cy.on('tap', 'node', handleNodeTap);
    cy.on('tap', 'edge', handleEdgeTap);
    cy.on('tap', handleBgTap);
    cy.on('mouseover', 'node, edge', handleMouseOver);
    cy.on('mouseout', 'node, edge', handleMouseOut);
    cyRef.current = cy;

    return () => {
      cy.off('tap', 'node', handleNodeTap);
      cy.off('tap', 'edge', handleEdgeTap);
      cy.off('tap', handleBgTap);
      cy.off('mouseover', 'node, edge', handleMouseOver);
      cy.off('mouseout', 'node, edge', handleMouseOut);
      cy.destroy();
      cyRef.current = null;
    };
  }, []);

  // Sync filtered elements into Cytoscape
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    const elements = toCytoscapeElements(filteredModel);
    cy.batch(() => {
      cy.elements().remove();
      if (elements.length > 0) {
        cy.add(elements);
      }
    });

    if (filteredModel.nodes.length > 0) {
      cy.layout(getLayoutOptions(layoutName)).run();
      cy.fit(undefined, 28);
    }
  }, [filteredModel, layoutName]);

  // Apply selection & neighborhood highlighting
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    const activeReasonPath =
      neighborhoodMode === 'paths' && activeRecommendation
        ? activeRecommendation.reasons[activeReasonIdx]?.path || null
        : null;

    const hasFocus = Boolean(selectedPath) || Boolean(selectedEdge) || Boolean(activeReasonPath);
    const { highlightedNodeIds, highlightedEdgeIds } = computeNeighborhoodHighlight(
      filteredModel,
      selectedPath,
      neighborhoodMode,
      activeReasonPath
    );

    if (selectedEdge) {
      highlightedEdgeIds.add(selectedEdge.id);
      highlightedNodeIds.add(selectedEdge.source);
      highlightedNodeIds.add(selectedEdge.target);
    }

    cy.batch(() => {
      cy.elements().removeClass('dimmed highlighted selected-node');
      if (!hasFocus) return;

      cy.elements().addClass('dimmed');
      for (const nodeId of highlightedNodeIds) {
        const el = cy.getElementById(nodeId);
        if (el.nonempty()) {
          el.removeClass('dimmed').addClass('highlighted');
        }
      }
      for (const edgeId of highlightedEdgeIds) {
        const el = cy.getElementById(edgeId);
        if (el.nonempty()) {
          el.removeClass('dimmed').addClass('highlighted');
        }
      }
      if (selectedPath) {
        const sel = cy.getElementById(selectedPath);
        if (sel.nonempty()) {
          sel.addClass('selected-node');
        }
      }
    });
  }, [filteredModel, selectedPath, selectedEdge, neighborhoodMode, activeRecommendation, activeReasonIdx]);

  function focusNode(nodePath) {
    setSelectedEdge(null);
    setSelectedPath(nodePath);
    setActiveRecTest(null);
    setNeighborhoodMode('all');
    const cy = cyRef.current;
    if (cy) {
      const el = cy.getElementById(nodePath);
      if (el.nonempty()) {
        cy.animate({ center: { eles: el }, zoom: Math.max(cy.zoom(), 1.15) }, { duration: 180 });
      }
    }
  }

  function handleSelectRecommendation(testPath) {
    setSelectedEdge(null);
    setActiveRecTest(testPath);
    setActiveReasonIdx(0);
    setSelectedPath(testPath);
    setNeighborhoodMode('paths');
  }

  function handleResetGraph() {
    setFilters(DEFAULT_GRAPH_FILTERS);
    setSearchQuery('');
    setSelectedPath(null);
    setSelectedEdge(null);
    setActiveRecTest(null);
    setNeighborhoodMode('all');
    const cy = cyRef.current;
    if (cy && filteredModel.nodes.length > 0) {
      cy.layout(getLayoutOptions(layoutName)).run();
      cy.fit(undefined, 28);
    }
  }

  function handleRecalculateLayout() {
    const cy = cyRef.current;
    if (cy && filteredModel.nodes.length > 0) {
      cy.layout(getLayoutOptions(layoutName)).run();
      cy.fit(undefined, 28);
    }
  }

  function toggleFilter(key) {
    setFilters((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const isEmpty = !loading && model.nodes.length === 0;

  return (
    <section className="panel" aria-label="Interactive dependency graph explorer">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Interactive Dependency & Impact Graph</h2>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--muted)' }}>
            Showing {filteredModel.nodes.length} of {model.totalNodes} nodes and {filteredModel.edges.length} of{' '}
            {model.totalEdges} edges
          </p>
        </div>
        <div className="row">
          <button
            type="button"
            className="secondary"
            title="Zoom in"
            aria-label="Zoom in"
            onClick={() => cyRef.current?.zoom(cyRef.current.zoom() * 1.25)}
          >
            Zoom +
          </button>
          <button
            type="button"
            className="secondary"
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => cyRef.current?.zoom(cyRef.current.zoom() * 0.8)}
          >
            Zoom -
          </button>
          <button
            type="button"
            className="secondary"
            title="Fit complete graph to viewport"
            aria-label="Fit graph to view"
            onClick={() => cyRef.current?.fit(undefined, 28)}
          >
            Fit
          </button>
          <button
            type="button"
            className="secondary"
            title="Recalculate node positions"
            aria-label="Recalculate layout"
            onClick={handleRecalculateLayout}
          >
            Recalculate Layout
          </button>
          <button
            type="button"
            className="secondary"
            title="Reset filters, selection, and zoom"
            aria-label="Reset graph"
            onClick={handleResetGraph}
          >
            Reset Graph
          </button>
        </div>
      </div>

      {model.truncated && (
        <div className="banner banner-warn" style={{ marginBottom: '0.75rem' }}>
          Graph view is bounded ({model.nodes.length} of {model.totalNodes} files shown). Use search or
          focus path to inspect specific neighborhoods.
        </div>
      )}

      {(snapshotState === 'queued' || snapshotState === 'running') && (
        <div className="banner banner-warn" style={{ marginBottom: '0.75rem' }}>
          Analysis is currently {snapshotState}; graph relationships may be incomplete until indexing finishes.
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="banner banner-err" style={{ marginBottom: '0.75rem' }}>
          {errorMsg}
        </div>
      )}

      <div className="graph-toolbar">
        <div className="row" style={{ flex: 1, minWidth: 220 }}>
          <input
            type="text"
            aria-label="Search graph files"
            placeholder="Search by file name, path, or extension..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: 1, minWidth: 200 }}
          />
          <select
            aria-label="Graph layout"
            value={layoutName}
            onChange={(e) => setLayoutName(e.target.value)}
          >
            <option value="breadthfirst">Breadth-first (Hierarchy)</option>
            <option value="cose">Force-directed (CoSE)</option>
            <option value="concentric">Concentric</option>
          </select>
        </div>

        <div className="row" role="group" aria-label="Graph filters">
          <label className="row" style={{ fontSize: '0.8rem' }}>
            <input type="checkbox" checked={filters.showSource} onChange={() => toggleFilter('showSource')} />
            Source files
          </label>
          <label className="row" style={{ fontSize: '0.8rem' }}>
            <input type="checkbox" checked={filters.showTests} onChange={() => toggleFilter('showTests')} />
            Test files
          </label>
          <label className="row" style={{ fontSize: '0.8rem' }}>
            <input type="checkbox" checked={filters.showImports} onChange={() => toggleFilter('showImports')} />
            Import edges
          </label>
          <label className="row" style={{ fontSize: '0.8rem' }}>
            <input
              type="checkbox"
              checked={filters.showTestImports}
              onChange={() => toggleFilter('showTestImports')}
            />
            Test edges
          </label>
          <label className="row" style={{ fontSize: '0.8rem' }}>
            <input
              type="checkbox"
              checked={filters.impactedOnly}
              onChange={() => toggleFilter('impactedOnly')}
              disabled={!impactResult}
            />
            Impacted only
          </label>
          <label className="row" style={{ fontSize: '0.8rem' }}>
            <input
              type="checkbox"
              checked={filters.uncertainOnly}
              onChange={() => toggleFilter('uncertainOnly')}
            />
            Uncertain/partial only
          </label>
        </div>
      </div>

      {searchQuery.trim() && (
        <section className="graph-search-results" aria-label="Graph search results">
          {searchMatches.length === 0 ? (
            <span style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
              No matching files for "{searchQuery}".
            </span>
          ) : (
            <div className="row">
              {searchMatches.slice(0, 12).map((node) => (
                <button
                  key={node.id}
                  type="button"
                  className="secondary mono"
                  onClick={() => focusNode(node.path)}
                >
                  {node.path}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="graph-legend" aria-label="Graph legend">
        <span className="legend-item">
          <span className="legend-dot" style={{ background: '#3b82f6' }} /> Source file
        </span>
        <span className="legend-item">
          <span className="legend-dot legend-diamond" style={{ background: '#10b981' }} /> Test file
        </span>
        <span className="legend-item">
          <span className="legend-dot" style={{ background: '#ef4444' }} /> Modified file
        </span>
        <span className="legend-item">
          <span className="legend-dot" style={{ background: '#f59e0b' }} /> Affected dependency
        </span>
        <span className="legend-item">
          <span className="legend-dot legend-diamond" style={{ background: '#8b5cf6' }} /> Recommended test
        </span>
      </div>

      <div className="graph-layout">
        <div className="graph-canvas-wrap">
          {hoverInfo && <div className="graph-tooltip mono">{hoverInfo}</div>}
          {loading && <div className="graph-overlay">Loading graph...</div>}
          {isEmpty && (
            <div className="graph-overlay">
              No files or dependencies available to display for this snapshot.
            </div>
          )}
          <div
            ref={containerRef}
            className="graph-canvas"
            role="img"
            aria-label="Cytoscape dependency and test impact graph"
          />
        </div>

        <div className="graph-side">
          <section className="panel" aria-label="Selected node details">
            <h3 style={{ marginTop: 0, fontSize: '0.95rem' }}>
              {selectedEdge ? 'Edge Details' : 'Node Details'}
            </h3>
            {selectedEdge ? (
              <div style={{ fontSize: '0.84rem' }}>
                <div className="mono">
                  {selectedEdge.source} -&gt; {selectedEdge.target}
                </div>
                <p style={{ margin: '0.35rem 0', color: 'var(--muted)' }}>
                  Relationship: <span className="mono">{selectedEdge.kind}</span> · Confidence:{' '}
                  <span className="mono">{selectedEdge.confidence}</span>
                </p>
                {selectedEdge.evidenceLine && (
                  <p style={{ margin: 0, color: 'var(--muted)' }}>
                    AST Evidence: line {selectedEdge.evidenceLine}, column {selectedEdge.evidenceColumn || 1}
                  </p>
                )}
              </div>
            ) : !selectedNode ? (
              <p style={{ fontSize: '0.84rem', color: 'var(--muted)', margin: 0 }}>
                Select a node or edge in the graph, or search for a file to inspect its dependencies,
                dependents, and associated tests.
              </p>
            ) : (
              <div style={{ fontSize: '0.84rem' }}>
                <div className="mono" style={{ fontWeight: 600 }}>
                  {selectedNode.path}
                </div>
                <p style={{ margin: '0.35rem 0', color: 'var(--muted)' }}>
                  Type: {selectedNode.isTest ? 'Test' : 'Source'} ({selectedNode.extension || 'unknown'}) ·
                  State: {selectedNode.parseState} · In: {selectedNode.inDegree} · Out: {selectedNode.outDegree}
                </p>

                <div className="row" style={{ margin: '0.5rem 0' }} role="group" aria-label="Neighborhood mode">
                  {[
                    ['all', 'All Neighbors'],
                    ['dependencies', 'Dependencies'],
                    ['dependents', 'Dependents'],
                    ['tests', 'Connected Tests']
                  ].map(([modeKey, label]) => (
                    <button
                      key={modeKey}
                      type="button"
                      className={neighborhoodMode === modeKey ? 'filter-pill-active' : 'secondary'}
                      onClick={() => setNeighborhoodMode(modeKey)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div>
                  <strong>Direct Dependencies ({selectedNeighbors.dependencies.length}):</strong>
                  <ul className="compact-list">
                    {selectedNeighbors.dependencies.map((d) => (
                      <li key={d.path} className="mono">
                        <button
                          type="button"
                          className="secondary mono"
                          style={{ padding: '0.1rem 0.4rem', fontSize: '0.78rem' }}
                          onClick={() => focusNode(d.path)}
                        >
                          {d.path}
                        </button>{' '}
                        ({d.kind})
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <strong>Direct Dependents ({selectedNeighbors.dependents.length}):</strong>
                  <ul className="compact-list">
                    {selectedNeighbors.dependents.map((d) => (
                      <li key={d.path} className="mono">
                        <button
                          type="button"
                          className="secondary mono"
                          style={{ padding: '0.1rem 0.4rem', fontSize: '0.78rem' }}
                          onClick={() => focusNode(d.path)}
                        >
                          {d.path}
                        </button>{' '}
                        ({d.kind})
                      </li>
                    ))}
                  </ul>
                </div>

                {selectedNode.associatedTests.length > 0 && (
                  <div>
                    <strong>Associated Tests:</strong>
                    <ul className="compact-list">
                      {selectedNode.associatedTests.map((t) => (
                        <li key={t} className="mono">
                          {t}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedNode.unresolvedImports.length > 0 && (
                  <div className="banner banner-warn" style={{ marginTop: '0.5rem', padding: '0.5rem' }}>
                    <strong>Unresolved Imports ({selectedNode.unresolvedImports.length}):</strong>
                    <ul className="compact-list">
                      {selectedNode.unresolvedImports.map((u, idx) => (
                        <li key={idx} className="mono">
                          {u.specifier}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="panel" aria-label="Impact explanation panel">
            <h3 style={{ marginTop: 0, fontSize: '0.95rem' }}>Impact & Explanation Paths</h3>
            {!impactResult ? (
              <p style={{ fontSize: '0.84rem', color: 'var(--muted)', margin: 0 }}>
                Select modified files in the Impact Explorer and click Analyze Impact to highlight
                affected modules and recommended tests.
              </p>
            ) : (
              <div style={{ fontSize: '0.84rem' }}>
                <div>
                  <strong>Modified ({impactResult.changedFiles.length}):</strong>{' '}
                  <span className="mono">{impactResult.changedFiles.join(', ')}</span>
                </div>
                <div style={{ marginTop: '0.5rem' }}>
                  <strong>Recommended Tests ({impactResult.recommendations.length}):</strong>
                  {impactResult.recommendations.length === 0 ? (
                    <p style={{ color: 'var(--muted)' }}>
                      No tests reached via static imports. Unselected tests must not be assumed safe to skip.
                    </p>
                  ) : (
                    <div className="row" style={{ marginTop: '0.35rem' }}>
                      {impactResult.recommendations.map((rec) => (
                        <button
                          key={rec.testPath}
                          type="button"
                          className={activeRecTest === rec.testPath ? 'filter-pill-active' : 'secondary'}
                          onClick={() => handleSelectRecommendation(rec.testPath)}
                        >
                          <span className="mono">{rec.testPath}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {activeRecommendation && (
                  <div className="banner" style={{ marginTop: '0.65rem' }}>
                    <div>
                      <strong>Explanation for </strong>
                      <span className="mono">{activeRecommendation.testPath}</span>
                      <span> ({activeRecommendation.uncertainty})</span>
                    </div>
                    {activeRecommendation.reasons.map((r, idx) => (
                      <div key={idx} style={{ marginTop: '0.35rem' }}>
                        <button
                          type="button"
                          className={activeReasonIdx === idx ? 'filter-pill-active' : 'secondary'}
                          style={{ padding: '0.25rem 0.5rem', fontSize: '0.78rem' }}
                          onClick={() => {
                            setActiveReasonIdx(idx);
                            setNeighborhoodMode('paths');
                          }}
                        >
                          Path {idx + 1}: {r.path.join(' -> ')}
                        </button>
                        <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: '0.15rem' }}>
                          Edges: {r.edgeKinds.join(' -> ')}
                        </div>
                      </div>
                    ))}
                    <p style={{ fontSize: '0.75rem', color: 'var(--muted)', margin: '0.5rem 0 0' }}>
                      {ADVISORY_DISCLAIMER} Static import edges do not guarantee runtime execution.
                    </p>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
