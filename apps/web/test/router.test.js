import { describe, expect, it } from 'vitest';
import { buildPath, matchRoute } from '../src/app/router.jsx';

describe('app router', () => {
  it('matches all primary CodeScope routes', () => {
    expect(matchRoute('/')).toEqual({ page: 'workspace', params: {} });
    expect(matchRoute('/repositories')).toEqual({ page: 'repositories', params: {} });
    expect(matchRoute('/import')).toEqual({ page: 'import', params: {} });
    expect(matchRoute('/repositories/r1')).toEqual({
      page: 'overview',
      params: { repositoryId: 'r1' }
    });
    expect(matchRoute('/repositories/r1/import')).toEqual({
      page: 'import',
      params: { repositoryId: 'r1' }
    });
    expect(matchRoute('/repositories/r1/history')).toEqual({
      page: 'history',
      params: { repositoryId: 'r1' }
    });
    expect(matchRoute('/repositories/r1/snapshots/s1/impact')).toEqual({
      page: 'impact',
      params: { repositoryId: 'r1', snapshotId: 's1' }
    });
    expect(matchRoute('/repositories/r1/snapshots/s1/graph')).toEqual({
      page: 'graph',
      params: { repositoryId: 'r1', snapshotId: 's1' }
    });
    expect(matchRoute('/repositories/r1/snapshots/s1/diagnostics')).toEqual({
      page: 'diagnostics',
      params: { repositoryId: 'r1', snapshotId: 's1' }
    });
    expect(matchRoute('/unknown/route')).toEqual({ page: 'not-found', params: {} });
    expect(matchRoute('/repositories/%E0%A4%A')).toEqual({ page: 'not-found', params: {} });
  });

  it('builds canonical paths for navigation destinations', () => {
    expect(buildPath('graph', { repositoryId: 'r1', snapshotId: 's1' })).toBe(
      '/repositories/r1/snapshots/s1/graph'
    );
    expect(buildPath('impact', { repositoryId: 'r1', snapshotId: 's1' })).toBe(
      '/repositories/r1/snapshots/s1/impact'
    );
    expect(buildPath('diagnostics', { repositoryId: 'r1', snapshotId: 's1' })).toBe(
      '/repositories/r1/snapshots/s1/diagnostics'
    );
    expect(buildPath('history', { repositoryId: 'r1' })).toBe('/repositories/r1/history');
  });
});
