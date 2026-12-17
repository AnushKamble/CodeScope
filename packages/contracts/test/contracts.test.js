import { describe, expect, it } from 'vitest';
import {
  ADVISORY_DISCLAIMER,
  ALLOWED_EXTENSIONS,
  CONFIDENCE_LABELS,
  EDGE_KINDS,
  IGNORED_DIRECTORIES,
  IMPORT_LIMITS,
  SNAPSHOT_STATES
} from '../src/index.js';

describe('@patchwork/contracts', () => {
  it('defines expected snapshot states and edge kinds', () => {
    expect(SNAPSHOT_STATES).toEqual(['queued', 'running', 'completed', 'partial', 'failed']);
    expect(EDGE_KINDS).toEqual(['imports', 'test_imports']);
    expect(CONFIDENCE_LABELS).toEqual(['direct_static', 'incomplete_context']);
  });

  it('enforces documented import limits and ignored directories', () => {
    expect(IMPORT_LIMITS.maxFiles).toBe(10_000);
    expect(IMPORT_LIMITS.maxTotalBytes).toBe(50 * 1024 * 1024);
    expect(IMPORT_LIMITS.maxFileBytes).toBe(1 * 1024 * 1024);
    expect(IGNORED_DIRECTORIES).toContain('node_modules');
    expect(IGNORED_DIRECTORIES).toContain('.git');
    expect(ALLOWED_EXTENSIONS).toContain('.js');
    expect(ALLOWED_EXTENSIONS).toContain('.ts');
  });

  it('includes an explicit advisory disclaimer without safe-to-skip claims', () => {
    expect(ADVISORY_DISCLAIMER.toLowerCase()).toContain('never proves');
  });
});
