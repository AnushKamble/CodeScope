import { ADVISORY_DISCLAIMER } from '@patchwork/contracts/constants';

export function App() {
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 880, margin: '2rem auto', padding: '0 1rem', color: '#111827' }}>
      <header>
        <h1>Patchwork</h1>
        <p>See what a change touches. Choose tests with evidence.</p>
      </header>
      <section aria-label="Workspace status">
        <p>No repository snapshot imported yet. Use the local CLI to import a JS/TS repository without executing repository code.</p>
        <p role="note" style={{ fontSize: '0.875rem', color: '#4b5563' }}>
          {ADVISORY_DISCLAIMER}
        </p>
      </section>
    </main>
  );
}
