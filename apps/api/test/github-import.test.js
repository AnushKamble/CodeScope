import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { parseGithubRepoUrl, validateGithubBranch } from '../src/github-import.js';

describe('parseGithubRepoUrl & validateGithubBranch', () => {
  it('accepts valid HTTPS github.com repository URLs and strips .git', () => {
    expect(parseGithubRepoUrl('https://github.com/AnushKamble/CodeScope')).toEqual({
      owner: 'AnushKamble',
      repo: 'CodeScope',
      name: 'AnushKamble/CodeScope',
      cloneUrl: 'https://github.com/AnushKamble/CodeScope.git'
    });
    expect(parseGithubRepoUrl('https://github.com/expressjs/express.git').name).toBe(
      'expressjs/express'
    );
  });

  it('rejects non-HTTPS, non-github.com, credentials, ports, and traversal URLs', () => {
    expect(() => parseGithubRepoUrl('http://github.com/a/b')).toThrow(/HTTPS/i);
    expect(() => parseGithubRepoUrl('https://127.0.0.1/a/b')).toThrow(/github\.com/i);
    expect(() => parseGithubRepoUrl('https://evil.example.com/a/b')).toThrow(/github\.com/i);
    expect(() => parseGithubRepoUrl('https://token@github.com/a/b')).toThrow(/credentials/i);
    expect(() => parseGithubRepoUrl('https://github.com/a/b/tree/main')).toThrow(/<owner>\/<repo>/i);
  });

  it('rejects flag-injection in branch names', () => {
    expect(validateGithubBranch('main')).toBe('main');
    expect(validateGithubBranch('release/v1.0')).toBe('release/v1.0');
    expect(() => validateGithubBranch('--upload-pack=evil')).toThrow(/Invalid GitHub branch/i);
    expect(() => validateGithubBranch('a..b')).toThrow(/Invalid GitHub branch/i);
  });
});

describe('POST /api/v1/repositories/import-github', () => {
  it('clones via injected runner, creates repo + snapshot, and enforces rate limit', async () => {
    const app = buildApp({
      githubImportRateLimit: 2,
      cloneGithubRepo: async ({ url }) => {
        const parsed = parseGithubRepoUrl(url);
        return {
          repositoryName: parsed.name,
          commitSha: 'abcdef1',
          files: [{ path: 'src/index.js', content: 'export const x = 1;' }]
        };
      },
      store: {
        createRepository: async (name) => ({ id: 'repo-gh-1', name }),
        createSnapshot: async (repoId, { commitSha }) => ({
          duplicate: false,
          snapshot: { id: 'snap-gh-1', repositoryId: repoId, commitSha, state: 'queued' },
          indexJob: { id: 'job-gh-1', state: 'queued' }
        })
      }
    });

    const res1 = await app.inject({
      method: 'POST',
      url: '/api/v1/repositories/import-github',
      payload: { url: 'https://github.com/AnushKamble/CodeScope' }
    });
    expect(res1.statusCode).toBe(202);
    expect(res1.json().repository.name).toBe('AnushKamble/CodeScope');
    expect(res1.json().snapshot.commitSha).toBe('abcdef1');

    const res2 = await app.inject({
      method: 'POST',
      url: '/api/v1/repositories/import-github',
      payload: { url: 'https://github.com/AnushKamble/CodeScope' }
    });
    expect(res2.statusCode).toBe(202);

    const res3 = await app.inject({
      method: 'POST',
      url: '/api/v1/repositories/import-github',
      payload: { url: 'https://github.com/AnushKamble/CodeScope' }
    });
    expect(res3.statusCode).toBe(429);
    expect(res3.json().error.code).toBe('RATE_LIMITED');

    await app.close();
  });
});
