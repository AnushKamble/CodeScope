import { useState } from 'react';
import { ADVISORY_DISCLAIMER } from '@patchwork/contracts/constants';

export const LESSONS = [
  {
    id: 'imports',
    title: '1. Static Imports (A -> B)',
    steps: [
      {
        heading: 'Import Arrow Direction',
        focusPath: 'src/checkout.ts',
        body: 'An arrow A -> B means file A statically imports file B. Here, src/checkout.ts imports src/pricing.js.'
      },
      {
        heading: 'Transitive Dependencies',
        focusPath: 'src/pricing.js',
        body: 'src/pricing.js imports src/math.js. Static edges are extracted from AST import declarations without executing code.'
      }
    ]
  },
  {
    id: 'reverse',
    title: '2. Reverse Traversal',
    steps: [
      {
        heading: 'Start from Modified File',
        focusPath: 'src/math.js',
        analyzePath: 'src/math.js',
        body: 'Suppose src/math.js changes. Impact travels in the reverse direction of import arrows—from imported module back to its importers.'
      },
      {
        heading: 'Direct & Indirect Importers',
        focusPath: 'src/pricing.js',
        body: 'First, src/pricing.js imports src/math.js. Then src/checkout.ts and tests/pricing.test.js import src/pricing.js.'
      },
      {
        heading: 'Candidate Tests & Evidence',
        focusPath: 'tests/checkout.test.js',
        body: 'Finally, tests/checkout.test.js imports src/checkout.ts, giving a traceable evidence chain back to src/math.js.'
      }
    ]
  },
  {
    id: 'cycles',
    title: '3. Import Cycles',
    steps: [
      {
        heading: 'Mutual Imports',
        focusPath: 'src/cycleA.js',
        body: 'src/cycleA.js and src/cycleB.js import each other. Reverse-BFS tracks a visited set so traversal always terminates without infinite loops.'
      }
    ]
  },
  {
    id: 'dynamic',
    title: '4. Dynamic Dependencies & Limits',
    steps: [
      {
        heading: 'Why Static Analysis Has Limits',
        focusPath: 'src/dynamic.js',
        body: `src/dynamic.js uses a computed import() expression. Static AST analysis records this as a warning instead of guessing. ${ADVISORY_DISCLAIMER}`
      }
    ]
  }
];

export function LessonsPanel({ availablePaths, onFocusNode, onAnalyzeFile, onClose }) {
  const [lessonIdx, setLessonIdx] = useState(0);
  const [stepIdx, setStepIdx] = useState(0);

  const lesson = LESSONS[lessonIdx];
  const step = lesson.steps[stepIdx];
  const nodeExists = availablePaths.has(step.focusPath);

  function activateStep(nextLessonIdx, nextStepIdx) {
    setLessonIdx(nextLessonIdx);
    setStepIdx(nextStepIdx);
    const target = LESSONS[nextLessonIdx].steps[nextStepIdx];
    if (availablePaths.has(target.focusPath)) {
      onFocusNode?.(target.focusPath);
      if (target.analyzePath) {
        onAnalyzeFile?.(target.analyzePath);
      }
    }
  }

  return (
    <section className="panel stack" aria-label="Guided dependency lessons">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <strong style={{ fontSize: '0.92rem' }}>Guided Lessons</strong>
          {LESSONS.map((l, idx) => (
            <button
              key={l.id}
              type="button"
              className={idx === lessonIdx ? 'pill-active' : 'secondary'}
              style={{ padding: '0.25rem 0.55rem', fontSize: '0.78rem' }}
              onClick={() => activateStep(idx, 0)}
            >
              {l.title}
            </button>
          ))}
        </div>
        <button type="button" className="secondary" onClick={onClose}>
          Exit Lesson
        </button>
      </div>

      <div className="nested-card stack" style={{ fontSize: '0.84rem' }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <strong>
            {step.heading} (Step {stepIdx + 1} of {lesson.steps.length})
          </strong>
          <span className="mono" style={{ color: 'var(--text-muted)' }}>
            {step.focusPath}
          </span>
        </div>
        <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{step.body}</p>
        {!nodeExists && (
          <div className="banner banner-warn">
            Node <span className="mono">{step.focusPath}</span> is not present in the currently
            loaded snapshot; load the sample-repo fixture to inspect it live.
          </div>
        )}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className="secondary"
            disabled={stepIdx === 0}
            onClick={() => activateStep(lessonIdx, stepIdx - 1)}
          >
            Back
          </button>
          <button
            type="button"
            disabled={stepIdx >= lesson.steps.length - 1}
            onClick={() => activateStep(lessonIdx, stepIdx + 1)}
          >
            Next step
          </button>
        </div>
      </div>
    </section>
  );
}
