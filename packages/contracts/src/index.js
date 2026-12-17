export const PARSER_VERSION = '1.0.0-ts-ast';

export const SNAPSHOT_STATES = Object.freeze([
  'queued',
  'running',
  'completed',
  'partial',
  'failed'
]);

export const JOB_STATES = Object.freeze([
  'queued',
  'running',
  'completed',
  'partial',
  'failed'
]);

export const EDGE_KINDS = Object.freeze([
  'imports',
  'test_imports'
]);

export const CONFIDENCE_LABELS = Object.freeze([
  'direct_static',
  'incomplete_context'
]);

export const ISSUE_SEVERITIES = Object.freeze([
  'info',
  'warning',
  'error'
]);

export const IMPORT_LIMITS = Object.freeze({
  maxFiles: 10_000,
  maxTotalBytes: 50 * 1024 * 1024,
  maxFileBytes: 1 * 1024 * 1024,
  maxImpactTests: 500,
  maxGraphDepth: 5
});

export const IGNORED_DIRECTORIES = Object.freeze([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage'
]);

export const ALLOWED_EXTENSIONS = Object.freeze([
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.mts',
  '.cts'
]);

export const ADVISORY_DISCLAIMER =
  'Advisory only: static import analysis is incomplete and never proves that unselected tests are safe to skip.';
