import { useEffect, useState } from 'react';
import { ADVISORY_DISCLAIMER } from '@patchwork/contracts/constants';

const PIPELINE_STEPS = [
  {
    id: '01',
    tag: 'INGEST',
    title: 'Safe Repository Ingestion',
    accent: '#72a7f8',
    summary: 'Import a public GitHub URL via shallow hook-free clone or walk a local directory via CLI.',
    detail: 'Enforces 10,000 files / 1 MiB per file / 50 MiB total caps; rejects symlinks, path traversal, and .env secrets.'
  },
  {
    id: '02',
    tag: 'AST PARSE',
    title: 'Zero-Execution Compiler API',
    accent: '#a78bfa',
    summary: 'TypeScript Compiler API (ts.createSourceFile) extracts static ESM imports, re-exports, and require().',
    detail: 'Never runs repo scripts or eval(). Syntax errors, dynamic import(), and unresolved local imports are logged as diagnostics.'
  },
  {
    id: '03',
    tag: 'SNAPSHOT DB',
    title: 'Immutable PostgreSQL Graph',
    accent: '#38bdf8',
    summary: 'Files and directed edges are pinned to a deterministic SHA-256 content hash in PostgreSQL.',
    detail: 'Database triggers lock terminal snapshots against mutation, and transient staged source bytes are deleted after indexing.'
  },
  {
    id: '04',
    tag: 'REVERSE-BFS',
    title: 'Deterministic Impact Traversal',
    accent: '#f59e0b',
    summary: 'Traces reverse imports from changed modules across distance layers to reach candidate test files.',
    detail: 'Visited sets terminate cycles cleanly and preserve exact source -> target evidence chains with AST line/column locations.'
  },
  {
    id: '05',
    tag: 'GRAPH & EXPORT',
    title: 'Cytoscape Explorer & Plan',
    accent: '#2dd4bf',
    summary: 'Inspect neighborhoods, step through propagation layers, and export .txt/.json advisory plans.',
    detail: ADVISORY_DISCLAIMER
  }
];

export function HowItWorksModal({ open, onClose }) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') {
        setAutoPlay(false);
        setActiveIdx((i) => (i + 1) % PIPELINE_STEPS.length);
      }
      if (e.key === 'ArrowLeft') {
        setAutoPlay(false);
        setActiveIdx((i) => (i - 1 + PIPELINE_STEPS.length) % PIPELINE_STEPS.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !autoPlay) return undefined;
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return undefined;

    const timer = setInterval(() => {
      setActiveIdx((i) => (i + 1) % PIPELINE_STEPS.length);
    }, 2400);
    return () => clearInterval(timer);
  }, [open, autoPlay]);

  if (!open) return null;

  const current = PIPELINE_STEPS[activeIdx];

  return (
    <div
      className="pixel-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="pixel-modal"
        role="dialog"
        aria-modal="true"
        aria-label="How CodeScope works"
      >
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: '0.85rem' }}>
          <div>
            <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--accent)' }}>
              [SYSTEM PIPELINE // 5 STAGES]
            </div>
            <h2 style={{ margin: '0.15rem 0 0', fontSize: '1.15rem' }}>How CodeScope Works</h2>
          </div>
          <div className="row">
            <button
              type="button"
              className={autoPlay ? 'pill-active' : 'secondary'}
              onClick={() => setAutoPlay((v) => !v)}
            >
              {autoPlay ? 'Pause' : 'Auto-play'}
            </button>
            <button type="button" className="secondary" onClick={onClose} aria-label="Close modal">
              Close [ESC]
            </button>
          </div>
        </div>

        {/* Pixelated Pipeline Blocks */}
        <div className="pixel-pipeline" role="tablist" aria-label="Pipeline steps">
          {PIPELINE_STEPS.map((step, idx) => {
            const isActive = idx === activeIdx;
            const isPassed = idx < activeIdx;
            return (
              <div key={step.id} className="pixel-step-wrap">
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`pixel-block ${isActive ? 'pixel-block-active' : ''} ${
                    isPassed ? 'pixel-block-passed' : ''
                  }`}
                  style={{ '--step-accent': step.accent }}
                  onClick={() => {
                    setAutoPlay(false);
                    setActiveIdx(idx);
                  }}
                >
                  <span className="mono pixel-step-num">[{step.id}]</span>
                  <span className="mono pixel-step-tag">{step.tag}</span>
                </button>
                {idx < PIPELINE_STEPS.length - 1 && (
                  <div
                    className={`pixel-connector ${
                      idx === activeIdx ? 'pixel-connector-flow' : ''
                    } ${idx < activeIdx ? 'pixel-connector-lit' : ''}`}
                    aria-hidden="true"
                  >
                    <span className="pixel-packet" />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Active Step Detail Card */}
        <div
          key={current.id}
          className="pixel-detail-card"
          style={{ '--step-accent': current.accent }}
        >
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="mono" style={{ color: current.accent, fontWeight: 700 }}>
              STEP {current.id} // {current.tag}
            </span>
            <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {activeIdx + 1} / {PIPELINE_STEPS.length}
            </span>
          </div>
          <h3 style={{ margin: '0.35rem 0 0.35rem', fontSize: '1.05rem' }}>{current.title}</h3>
          <p style={{ margin: '0 0 0.45rem', color: 'var(--text-primary)', fontSize: '0.88rem' }}>
            {current.summary}
          </p>
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
            {current.detail}
          </p>
        </div>

        <div className="row" style={{ justifyContent: 'space-between', marginTop: '0.85rem' }}>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setAutoPlay(false);
              setActiveIdx((i) => (i - 1 + PIPELINE_STEPS.length) % PIPELINE_STEPS.length);
            }}
          >
            &lt; Prev Step
          </button>
          <button
            type="button"
            onClick={() => {
              setAutoPlay(false);
              setActiveIdx((i) => (i + 1) % PIPELINE_STEPS.length);
            }}
          >
            Next Step &gt;
          </button>
        </div>
      </section>
    </div>
  );
}
