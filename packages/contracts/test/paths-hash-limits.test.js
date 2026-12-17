import { describe, expect, it } from 'vitest';
import {
  IMPORT_LIMITS,
  computeSnapshotHash,
  normalizeAndValidatePath,
  validateSnapshotFiles
} from '../src/index.js';

describe('normalizeAndValidatePath', () => {
  it('accepts valid JS/TS relative paths and detects language', () => {
    expect(normalizeAndValidatePath('src/checkout.ts')).toEqual({
      path: 'src/checkout.ts',
      language: 'ts'
    });
    expect(normalizeAndValidatePath('tests/pricing.test.js')).toEqual({
      path: 'tests/pricing.test.js',
      language: 'js'
    });
  });

  it('rejects traversal, absolute paths, NUL bytes, backslashes, and encoded separators', () => {
    expect(() => normalizeAndValidatePath('../secret.js')).toThrow(/traversal/i);
    expect(() => normalizeAndValidatePath('src/../../secret.js')).toThrow(/traversal/i);
    expect(() => normalizeAndValidatePath('/etc/passwd.js')).toThrow(/absolute/i);
    expect(() => normalizeAndValidatePath('C:/repo/index.js')).toThrow(/absolute/i);
    expect(() => normalizeAndValidatePath('src\\index.js')).toThrow(/forward slashes/i);
    expect(() => normalizeAndValidatePath('src/bad\0.js')).toThrow(/NUL/i);
    expect(() => normalizeAndValidatePath('src/%2e%2e/a.js')).toThrow(/encoded/i);
  });

  it('rejects ignored directories, credential files, and disallowed extensions', () => {
    expect(() => normalizeAndValidatePath('node_modules/pkg/index.js')).toThrow(/Ignored directory/i);
    expect(() => normalizeAndValidatePath('.git/config.js')).toThrow(/Ignored directory/i);
    expect(() => normalizeAndValidatePath('.env')).toThrow(/Credential file/i);
    expect(() => normalizeAndValidatePath('.ssh/id_rsa.js')).toThrow(/Credential directory/i);
    expect(() => normalizeAndValidatePath('README.md')).toThrow(/Unsupported file extension/i);
  });
});

describe('computeSnapshotHash', () => {
  it('produces identical hash regardless of input file order', () => {
    const a = { path: 'src/a.js', content: 'export const a = 1;\n' };
    const b = { path: 'src/b.ts', content: 'export const b = 2;\n' };

    const hash1 = computeSnapshotHash([a, b]);
    const hash2 = computeSnapshotHash([b, a]);
    expect(hash1).toBe(hash2);
    expect(hash1).toMatch(/^[a-f0-9]{64}$/);
  });

  it('changes hash when path or content changes', () => {
    const base = computeSnapshotHash([{ path: 'src/a.js', content: 'export const a = 1;' }]);
    const diffContent = computeSnapshotHash([{ path: 'src/a.js', content: 'export const a = 2;' }]);
    const diffPath = computeSnapshotHash([{ path: 'src/b.js', content: 'export const a = 1;' }]);

    expect(base).not.toBe(diffContent);
    expect(base).not.toBe(diffPath);
  });
});

describe('validateSnapshotFiles', () => {
  it('rejects duplicate normalized paths and oversized files', () => {
    expect(() =>
      validateSnapshotFiles([
        { path: 'src/a.js', content: 'a' },
        { path: 'src/./a.js', content: 'b' }
      ])
    ).toThrow(/Duplicate normalized path/i);

    const bigContent = 'x'.repeat(IMPORT_LIMITS.maxFileBytes + 1);
    expect(() =>
      validateSnapshotFiles([{ path: 'src/big.js', content: bigContent }])
    ).toThrow(/exceeds/i);
  });
});
