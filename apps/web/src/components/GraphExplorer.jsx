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
import { architecturePositions } from '../graph/layout.js';
import { LessonsPanel } from './LessonsPanel.jsx';

const FILE_GLYPH = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges" fill="#e0d4ff"><path d="M3 1h7v2h2v2h2v10H3z M5 3v10h7V7H8V3z"/></svg>')}`;
const CYTOSCAPE_STYLESHEET = [
  { selector: 'node', style: {
    label: 'data(label)', shape: 'ellipse', width: 38, height: 38,
    'font-size': 12, 'font-family': 'Inter, Segoe UI, sans-serif',
    color: '#e1d8f0', 'text-valign': 'bottom', 'text-margin-y': 8,
    'text-max-width': 150, 'text-wrap': 'ellipsis',
    'text-background-color': '#100d17', 'text-background-opacity': 0.88,
    'text-background-padding': 3, 'background-color': '#302044',
    'background-image': FILE_GLYPH, 'background-width': '45%', 'background-height': '45%',
    'border-width': 2, 'border-color': '#ac84f4'
  }},
  { selector: 'node[?isTest]', style: {
    shape: 'ellipse', 'background-color': '#412841', 'border-color': '#e3a1df',
    'border-style': 'double', 'border-width': 4
  }},
  { selector: 'node[impactCategory = "modified"]', style: {
    'background-color': '#4c3925', 'border-color': '#e9b66e', 'border-width': 3
  }},
  { selector: 'node[impactCategory = "affected"]', style: {
    'background-color': '#30294b', 'border-color': '#a6a1ff', 'border-width': 3
  }},
  { selector: 'node[impactCategory = "recommended_test"]', style: {
    'background-color': '#392655', 'border-color': '#c2a2ff', 'border-width': 4
  }},
  { selector: 'edge', style: {
    width: 1.5, 'line-color': '#554366', 'target-arrow-color': '#79608f',
    'target-arrow-shape': 'triangle', 'curve-style': 'bezier', 'arrow-scale': 0.8,
    'line-opacity': 0.85
  }},
  { selector: 'edge[kind = "test_imports"]', style: {
    'line-style': 'dashed', 'line-color': '#b77bb5', 'target-arrow-color': '#b77bb5'
  }},
  { selector: 'edge[?isImpactEdge], edge.highlighted', style: {
    width: 2.5, 'line-color': '#bf9bff', 'target-arrow-color': '#bf9bff'
  }},
  { selector: '.dimmed', style: { opacity: 0.2 }},
  { selector: 'node.highlighted', style: { opacity: 1, 'border-width': 3 }},
  { selector: 'node.selected-node', style: {
    opacity: 1, 'border-width': 4, 'border-color': '#f3e8ff',
    'font-weight': 'bold', 'overlay-color': '#bf9bff', 'overlay-opacity': 0.09,
    'overlay-padding': 7
  }}
];

function getLayoutOptions(layoutName, model) {
  if (layoutName === 'architecture') {
    const positions = architecturePositions(model.nodes, model.edges);
    return { name: 'preset', animate: false, fit: true, padding: 45,
      positions: (node) => positions.get(node.id()) || { x: 0, y: 0 } };
  }
  if (layoutName === 'cose') return {
    name: 'cose', animate: false, randomize: false, nodeRepulsion: 12000,
    idealEdgeLength: 120, nodeDimensionsIncludeLabels: true, padding: 45
  };
  if (layoutName === 'concentric') return {
    name: 'concentric', animate: false, minNodeSpacing: 55,
    nodeDimensionsIncludeLabels: true, padding: 45
  };
  return { name: 'breadthfirst', directed: true, animate: false,
    spacingFactor: 1.6, padding: 45, nodeDimensionsIncludeLabels: true };
}

export function GraphExplorer({
  graphData,
  impactResult,
  loading,
  errorMsg,
  snapshotState,
  initialSelectedTest = null,
  focusPath: _focusPath = '',
  onClearFocus: _onClearFocus,
  onClearImpact,
  onFocusNeighborhood,
  onSearchSnapshot,
  onAnalyzeFile,
  onNotify
}) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);

  const [filters, setFilters] = useState(DEFAULT_GRAPH_FILTERS);
  const [searchQuery, setSearchQuery] = useState('');
  const [layoutName, setLayoutName] = useState('architecture');
  const [selectedPath, setSelectedPath] = useState(initialSelectedTest);
  const [selectedEdge, setSelectedEdge] = useState(null);
  const [hoverInfo, setHoverInfo] = useState(null);
  const [neighborhoodMode, setNeighborhoodMode] = useState(initialSelectedTest ? 'paths' : 'all');
  const [activeRecTest, setActiveRecTest] = useState(initialSelectedTest);
  const [activeReasonIdx, setActiveReasonIdx] = useState(0);
  const [activeLayer, setActiveLayer] = useState(null);

  const layers = impactResult?.layers || [];

  useEffect(() => {
    setActiveLayer(null);
  }, [impactResult]);

  const [showLeftBrowser, setShowLeftBrowser] = useState(
    () => false
  );
  const [showRightInspector, setShowRightInspector] = useState(Boolean(initialSelectedTest));
  const [showHowToRead, setShowHowToRead] = useState(false);
  const [showLessons, setShowLessons] = useState(false);
  const [apiSearchResults, setApiSearchResults] = useState([]);

  useEffect(() => {
    if (!onSearchSnapshot || !searchQuery.trim()) {
      setApiSearchResults([]);
      return undefined;
    }
    let active = true;
    const timer = setTimeout(() => {
      onSearchSnapshot(searchQuery)
        .then((items) => {
          if (active) setApiSearchResults(items);
        })
        .catch(() => {
          if (active) setApiSearchResults([]);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery, onSearchSnapshot]);

  const model = useMemo(() => buildGraphModel(graphData, impactResult), [graphData, impactResult]);
  const filteredModel = useMemo(() => filterGraphModel(model, filters), [model, filters]);
  const searchMatches = useMemo(() => searchGraphNodes(model.nodes, searchQuery), [model.nodes, searchQuery]);

  const browserFiles = useMemo(() => {
    if (!searchQuery.trim()) return filteredModel.nodes;
    const matchIds = new Set(searchMatches.map((n) => n.id));
    return filteredModel.nodes.filter((n) => matchIds.has(n.id));
  }, [filteredModel.nodes, searchQuery, searchMatches]);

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

  useEffect(() => {
    if (initialSelectedTest) {
      setActiveRecTest(initialSelectedTest);
      setSelectedPath(initialSelectedTest);
      setNeighborhoodMode('paths');
    }
  }, [initialSelectedTest]);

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
      setShowRightInspector(true);
      if (window.innerWidth <= 1100) setShowLeftBrowser(false);
      setActiveRecTest(null);
      setNeighborhoodMode('all');
    };

    const handleEdgeTap = (evt) => {
      const data = evt.target.data();
      setSelectedPath(null);
      setActiveRecTest(null);
      setShowRightInspector(true);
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
        setHoverInfo(
          `${data.path} (${data.isTest ? 'test' : 'source'} · in:${data.inDegree} out:${data.outDegree})`
        );
      } else {
        setHoverInfo(`${data.source} -> ${data.target} [${data.kind}]`);
      }
    };

    const handleMouseOut = () => setHoverInfo(null);

    const handleKeyDown = (evt) => {
      if (evt.key === 'Escape') {
        setSelectedPath(null);
        setSelectedEdge(null);
        setActiveRecTest(null);
      }
    };

    cy.on('tap', 'node', handleNodeTap);
    cy.on('tap', 'edge', handleEdgeTap);
    cy.on('tap', handleBgTap);
    cy.on('mouseover', 'node, edge', handleMouseOver);
    cy.on('mouseout', 'node, edge', handleMouseOut);
    window.addEventListener('keydown', handleKeyDown);
    cyRef.current = cy;

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      cy.off('tap', 'node', handleNodeTap);
      cy.off('tap', 'edge', handleEdgeTap);
      cy.off('tap', handleBgTap);
      cy.off('mouseover', 'node, edge', handleMouseOver);
      cy.off('mouseout', 'node, edge', handleMouseOut);
      cy.destroy();
      cyRef.current = null;
    };
  }, []);

  // Resize Cytoscape when drawers collapse/expand
  useEffect(() => {
    const cy = cyRef.current;
    if (cy) {
      cy.resize();
      if (cy.nodes().nonempty()) cy.fit(undefined, 45);
    }
  }, [showLeftBrowser, showRightInspector]);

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
      cy.layout(getLayoutOptions(layoutName, filteredModel)).run();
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

    const hasLayerStepping = activeLayer !== null && layers.length > 0;
    const hasFocus =
      Boolean(selectedPath) || Boolean(selectedEdge) || Boolean(activeReasonPath) || hasLayerStepping;
    const { highlightedNodeIds, highlightedEdgeIds } = computeNeighborhoodHighlight(
      filteredModel,
      selectedPath,
      neighborhoodMode,
      activeReasonPath
    );

    if (hasLayerStepping && !activeReasonPath && !selectedPath && !selectedEdge) {
      for (const layer of layers) {
        if (layer.distance > activeLayer) continue;
        for (const f of layer.files) highlightedNodeIds.add(f);
        for (const e of layer.edges) {
          highlightedEdgeIds.add(`${e.sourcePath}->${e.targetPath}:${e.kind}`);
        }
      }
    }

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
        if (el.nonempty()) el.removeClass('dimmed').addClass('highlighted');
      }
      for (const edgeId of highlightedEdgeIds) {
        const el = cy.getElementById(edgeId);
        if (el.nonempty()) el.removeClass('dimmed').addClass('highlighted');
      }
      if (selectedPath) {
        const sel = cy.getElementById(selectedPath);
        if (sel.nonempty()) sel.addClass('selected-node');
      }
    });
  }, [filteredModel, selectedPath, selectedEdge, neighborhoodMode, activeRecommendation, activeReasonIdx]);

  function focusNode(nodePath) {
    setSelectedEdge(null);
    setSelectedPath(nodePath);
    setShowRightInspector(true);
    if (window.innerWidth <= 1100) setShowLeftBrowser(false);
    setActiveRecTest(null);
    setNeighborhoodMode('all');
    const cy = cyRef.current;
    if (cy) {
      const el = cy.getElementById(nodePath);
      if (el.nonempty()) {
        cy.center(el);
        cy.zoom(Math.max(cy.zoom(), 1.15));
      } else if (onFocusNeighborhood) {
        onFocusNeighborhood(nodePath);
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
      cy.layout(getLayoutOptions(layoutName, filteredModel)).run();
      cy.fit(undefined, 28);
    }
  }

  function handleRecalculateLayout() {
    const cy = cyRef.current;
    if (cy && filteredModel.nodes.length > 0) {
      cy.layout(getLayoutOptions(layoutName, filteredModel)).run();
      cy.fit(undefined, 28);
    }
  }

  function toggleFilter(key) {
    setFilters((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function copyRelativePath(p) {
    try {
      await navigator.clipboard.writeText(p);
      onNotify?.(`Copied "${p}"`);
    } catch {
      onNotify?.('Copy failed');
    }
  }

  const isEmpty = !loading && model.nodes.length === 0;
  const panesClass = `graph-panes ${showLeftBrowser ? '' : 'no-left'} ${showRightInspector ? '' : 'no-right'}`;

  return (
    <section className="graph-workspace" aria-label="Interactive dependency graph explorer">
      <div className="graph-toolbar">
        <div className="graph-toolbar-main">
          <input type="search" aria-label="Search graph files"
            placeholder="Search files or paths" value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)} />
          <select aria-label="Graph layout" value={layoutName} onChange={(e) => setLayoutName(e.target.value)}>
            <option value="architecture">Dependency flow</option>
            <option value="breadthfirst">Breadth-first</option>
            <option value="cose">Network</option>
            <option value="concentric">Concentric</option>
          </select>
          <details className="graph-options">
            <summary>Filters</summary>
            <div className="graph-options-body" role="group" aria-label="Graph filters">
              {[
                ['showSource', 'Source files'], ['showTests', 'Test files'],
                ['showImports', 'Imports'], ['showTestImports', 'Test edges'],
                ['impactedOnly', 'Impacted only'], ['uncertainOnly', 'Uncertain only']
              ].map(([key, label]) => (
                <label key={key}><input type="checkbox" checked={filters[key]}
                  disabled={key === 'impactedOnly' && !impactResult}
                  onChange={() => toggleFilter(key)} /> {label}</label>
              ))}
            </div>
          </details>
        </div>
        <div className="graph-toolbar-actions">
          <button type="button" className={showLeftBrowser ? 'pill-active' : 'secondary'}
            aria-label="Toggle file browser" onClick={() => {
              setShowLeftBrowser((v) => !v);
              if (window.innerWidth <= 1100) setShowRightInspector(false);
            }}>Files</button>
          <button type="button" className={showRightInspector ? 'pill-active' : 'secondary'}
            aria-label="Toggle inspector" onClick={() => {
              setShowRightInspector((v) => !v);
              if (window.innerWidth <= 1100) setShowLeftBrowser(false);
            }}>Inspector</button>
          <details className="graph-options">
            <summary>More</summary>
            <div className="graph-options-body">
              <button type="button" className="secondary" onClick={handleRecalculateLayout}>Recalculate layout</button>
              <button type="button" className="secondary" onClick={handleResetGraph}>Reset graph</button>
              <button type="button" className="secondary" onClick={() => setShowHowToRead((v) => !v)}>Legend &amp; help</button>
              <button type="button" className="secondary" onClick={() => setShowLessons((v) => !v)}>Lessons</button>
            </div>
          </details>
        </div>
      </div>

      {showLessons && (
        <LessonsPanel
          availablePaths={new Set(model.nodes.map((n) => n.path))}
          onFocusNode={focusNode}
          onAnalyzeFile={onAnalyzeFile}
          onClose={() => setShowLessons(false)}
        />
      )}

      {showHowToRead && (
        <div className="banner" role="note">
          <strong>How to read this graph:</strong> An arrow <code>A -&gt; B</code> means file{' '}
          <code>A</code> statically imports/depends on file <code>B</code>. Solid edges are source{' '}
          <code>imports</code>; dashed violet edges are <code>test_imports</code>. Unresolved
          imports appear in the inspector rather than as fabricated nodes.
        </div>
      )}

      {model.truncated && (
        <div className="banner banner-warn">
          Showing {model.nodes.length} of {model.totalNodes} files (bounded view). Use search to
          locate specific modules.
        </div>
      )}

      {(snapshotState === 'queued' || snapshotState === 'running') && (
        <div className="banner banner-warn">
          Indexing is currently {snapshotState}; graph relationships may be incomplete.
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="banner banner-err">
          {errorMsg}
        </div>
      )}

      {/* 3-Pane Desktop Workspace */}
      <div className={panesClass}>
        {showLeftBrowser && (
          <aside className="graph-browser" aria-label="Graph file browser">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ fontSize: '0.86rem' }}>Files</strong>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                {filteredModel.nodes.length}/{model.totalNodes} nodes · {filteredModel.edges.length}/
                {model.totalEdges} edges
              </span>
            </div>

            {searchQuery.trim() && searchMatches.length === 0 && apiSearchResults.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                No matching files for "{searchQuery}".
              </div>
            ) : (
              <div className="stack" style={{ gap: '0.25rem' }}>
                {browserFiles.map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    className={selectedPath === node.path ? 'pill-active mono' : 'secondary mono'}
                    style={{
                      justifyContent: 'space-between',
                      fontSize: '0.78rem',
                      padding: '0.32rem 0.5rem'
                    }}
                    onClick={() => focusNode(node.path)}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {node.path}
                    </span>
                    <span>{node.isTest ? 'T' : 'S'}</span>
                  </button>
                ))}
                {searchQuery.trim() &&
                  apiSearchResults
                    .filter((f) => !browserFiles.some((b) => b.path === f.path))
                    .map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className="secondary mono"
                        style={{
                          justifyContent: 'space-between',
                          fontSize: '0.78rem',
                          padding: '0.32rem 0.5rem'
                        }}
                        title="Outside current graph subset — click to load focused neighborhood"
                        onClick={() => focusNode(f.path)}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {f.path}
                        </span>
                        <span>+</span>
                      </button>
                    ))}
              </div>
            )}
          </aside>
        )}

        {/* Center Cytoscape Canvas */}
        <div className="graph-center">
          {hoverInfo && <div className="graph-tooltip mono">{hoverInfo}</div>}
          {loading && <div className="graph-overlay">Loading graph...</div>}
          {isEmpty && (
            <div className="graph-overlay">
              <strong>No graph elements to display</strong>
              <span>Import a repository snapshot or clear active filters to view nodes.</span>
            </div>
          )}
          <div
            ref={containerRef}
            className="graph-canvas"
            role="img"
            aria-label="Cytoscape dependency and test impact graph"
          />
          <div className="graph-zoom-controls" aria-label="Graph view controls">
            <button type="button" className="secondary" aria-label="Zoom in" onClick={() => cyRef.current?.zoom(cyRef.current.zoom() * 1.25)}>+</button>
            <button type="button" className="secondary" aria-label="Zoom out" onClick={() => cyRef.current?.zoom(cyRef.current.zoom() * 0.8)}>−</button>
            <button type="button" className="secondary" aria-label="Fit graph to view" onClick={() => cyRef.current?.fit(undefined, 45)}>Fit</button>
          </div>
          <div className="graph-legend-bar" aria-label="Graph legend">
            <span className="legend-item">
              <span className="legend-dot" style={{ background: 'var(--source-color)' }} /> Source
            </span>
            <span className="legend-item">
              <span className="legend-dot legend-diamond" style={{ background: 'var(--test-color)' }} /> Test
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: 'var(--modified-color)' }} /> Modified
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: 'var(--affected-color)' }} /> Affected
            </span>
            <span className="legend-item">
              <span className="legend-dot legend-diamond" style={{ background: 'var(--recommended-color)' }} /> Candidate Test
            </span>
            <span className="legend-item" style={{ marginLeft: 'auto', color: 'var(--text-muted)' }}>
              A -&gt; B means A imports B
            </span>
          </div>
        </div>

        {/* Right Contextual Inspector */}
        {showRightInspector && (
          <aside className="graph-inspector" aria-label="Graph inspector">
            <div className="graph-inspector-heading">
              <strong>Inspector</strong>
              <button type="button" className="secondary" onClick={() => setShowRightInspector(false)} aria-label="Close inspector">×</button>
            </div>
            <section className="nested-card stack" aria-label="Selected node details">
              <h2 style={{ margin: 0, fontSize: '0.92rem' }}>
                {selectedEdge ? 'Edge Details' : selectedNode ? 'Node Inspector' : 'Explore the Graph'}
              </h2>

              {selectedEdge ? (
                <div className="stack" style={{ fontSize: '0.82rem' }}>
                  <div className="mono">
                    {selectedEdge.source} -&gt; {selectedEdge.target}
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    Type: <span className="mono">{selectedEdge.kind}</span> · Confidence:{' '}
                    <span className="mono">{selectedEdge.confidence}</span>
                  </div>
                  {selectedEdge.evidenceLine && (
                    <div style={{ color: 'var(--text-secondary)' }}>
                      AST Evidence: line {selectedEdge.evidenceLine}, col {selectedEdge.evidenceColumn || 1}
                    </div>
                  )}
                </div>
              ) : !selectedNode ? (
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  Click a node or edge, or pick a file on the left, to inspect its dependencies,
                  dependents, and associated tests. Press Escape to clear selection.
                </p>
              ) : (
                <div className="stack" style={{ fontSize: '0.82rem' }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="mono" style={{ fontWeight: 600 }}>
                      {selectedNode.path}
                    </span>
                    <button
                      type="button"
                      className="secondary"
                      style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem' }}
                      onClick={() => copyRelativePath(selectedNode.path)}
                    >
                      Copy path
                    </button>
                  </div>

                  <div style={{ color: 'var(--text-secondary)' }}>
                    {selectedNode.isTest ? 'Test file' : 'Source file'} ({selectedNode.extension || '?'}) ·{' '}
                    State: {selectedNode.parseState} · In: {selectedNode.inDegree} · Out:{' '}
                    {selectedNode.outDegree}
                  </div>

                  <div className="row" role="group" aria-label="Neighborhood mode">
                    {[
                      ['all', 'All'],
                      ['dependencies', 'Dependencies'],
                      ['dependents', 'Dependents'],
                      ['tests', 'Tests']
                    ].map(([modeKey, label]) => (
                      <button
                        key={modeKey}
                        type="button"
                        className={neighborhoodMode === modeKey ? 'pill-active' : 'secondary'}
                        style={{ padding: '0.25rem 0.5rem', fontSize: '0.76rem' }}
                        onClick={() => setNeighborhoodMode(modeKey)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <strong>Dependencies ({selectedNeighbors.dependencies.length})</strong>
                    <ul className="compact-list">
                      {selectedNeighbors.dependencies.map((d) => (
                        <li key={d.path} className="mono">
                          <button
                            type="button"
                            className="secondary mono"
                            style={{ padding: '0.1rem 0.35rem', fontSize: '0.75rem' }}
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
                    <strong>Dependents ({selectedNeighbors.dependents.length})</strong>
                    <ul className="compact-list">
                      {selectedNeighbors.dependents.map((d) => (
                        <li key={d.path} className="mono">
                          <button
                            type="button"
                            className="secondary mono"
                            style={{ padding: '0.1rem 0.35rem', fontSize: '0.75rem' }}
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
                      <strong>Associated Tests</strong>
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
                    <div className="banner banner-warn" style={{ padding: '0.45rem' }}>
                      <strong>Unresolved Imports ({selectedNode.unresolvedImports.length})</strong>
                      <ul className="compact-list">
                        {selectedNode.unresolvedImports.map((u, idx) => (
                          <li key={idx} className="mono">
                            {u.specifier}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {onAnalyzeFile && (
                    <button type="button" onClick={() => onAnalyzeFile(selectedNode.path)}>
                      Analyze Impact for File
                    </button>
                  )}
                </div>
              )}
            </section>

            <section className="nested-card stack" aria-label="Impact explanation panel">
              <h2 style={{ margin: 0, fontSize: '0.92rem' }}>Impact &amp; Explanation Paths</h2>
              {!impactResult ? (
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  Run Impact Analysis or click &ldquo;Analyze Impact for File&rdquo; on a node to
                  highlight affected modules and evidence paths.
                </p>
              ) : (
                <div className="stack" style={{ fontSize: '0.82rem' }}>
                  <div>
                    <strong>Modified:</strong>{' '}
                    <span className="mono">{impactResult.changedFiles.join(', ')}</span>
                  </div>

                  {layers.length > 0 && (
                    <div className="stack" style={{ padding: '0.45rem', background: 'var(--bg-app)', borderRadius: 6, border: '1px solid var(--border)' }} aria-label="Impact propagation controls">
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <strong>Propagation Layers</strong>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {activeLayer === null ? 'All layers' : `Layer ${activeLayer} / ${layers.length - 1}`}
                        </span>
                      </div>
                      <div className="row">
                        <button
                          type="button"
                          className="secondary"
                          style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem' }}
                          onClick={() => {
                            setSelectedPath(null);
                            setActiveRecTest(null);
                            setActiveLayer((prev) =>
                              prev === null ? 0 : Math.min(prev + 1, layers.length - 1)
                            );
                          }}
                        >
                          Next layer
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem' }}
                          onClick={() => {
                            setActiveLayer(null);
                          }}
                        >
                          Show all
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem' }}
                          onClick={() => {
                            setSelectedPath(null);
                            setActiveRecTest(null);
                            setActiveLayer(0);
                          }}
                        >
                          Start at layer 0
                        </button>
                        {onClearImpact && (
                          <button
                            type="button"
                            className="secondary"
                            style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem' }}
                            onClick={onClearImpact}
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <ul className="compact-list mono" style={{ fontSize: '0.74rem', maxHeight: 90, overflowY: 'auto' }}>
                        {layers
                          .filter((l) => activeLayer === null || l.distance <= activeLayer)
                          .map((l) => (
                            <li key={l.distance}>
                              L{l.distance}: {l.files.join(', ')}
                            </li>
                          ))}
                      </ul>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        Static reverse-BFS layers only; does not represent runtime execution.
                      </div>
                    </div>
                  )}
                  {impactResult.recommendations.length === 0 ? (
                    <div style={{ color: 'var(--text-secondary)' }}>
                      No candidate tests reached via static imports. Unselected tests must not be
                      assumed safe to skip.
                    </div>
                  ) : (
                    <div className="row">
                      {impactResult.recommendations.map((rec) => (
                        <button
                          key={rec.testPath}
                          type="button"
                          className={activeRecTest === rec.testPath ? 'pill-active' : 'secondary'}
                          style={{ padding: '0.25rem 0.5rem', fontSize: '0.76rem' }}
                          onClick={() => handleSelectRecommendation(rec.testPath)}
                        >
                          <span className="mono">{rec.testPath}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {activeRecommendation && (
                    <div className="stack" style={{ borderTop: '1px solid var(--border)', paddingTop: '0.5rem' }}>
                      <div>
                        <strong>Explanation ({activeRecommendation.uncertainty})</strong>
                      </div>
                      {activeRecommendation.reasons.map((r, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className={activeReasonIdx === idx ? 'pill-active mono' : 'secondary mono'}
                          style={{ padding: '0.25rem 0.45rem', fontSize: '0.75rem', textAlign: 'left' }}
                          onClick={() => {
                            setActiveReasonIdx(idx);
                            setNeighborhoodMode('paths');
                          }}
                        >
                          {r.path.join(' -> ')}
                        </button>
                      ))}
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {ADVISORY_DISCLAIMER}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          </aside>
        )}
      </div>
    </section>
  );
}
