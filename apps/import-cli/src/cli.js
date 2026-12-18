import path from 'node:path';
import { IMPORT_LIMITS } from '@patchwork/contracts';
import { readLocalGitChanges } from './git-changes.js';
import { uploadSnapshot } from './upload.js';

export function getCliInfo() {
  return {
    service: 'patchwork-import-cli',
    limits: IMPORT_LIMITS
  };
}

export function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--path' && argv[i + 1]) {
      args.rootDir = argv[++i];
    } else if (token === '--name' && argv[i + 1]) {
      args.repositoryName = argv[++i];
    } else if (token === '--api' && argv[i + 1]) {
      args.apiUrl = argv[++i];
    } else if (token === '--commit' && argv[i + 1]) {
      args.commitSha = argv[++i];
    } else if (token === '--git-diff' && argv[i + 1]) {
      args.gitBaseRef = argv[++i];
    }
  }
  return args;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const parsed = parseCliArgs(process.argv.slice(2));
  if (!parsed.rootDir) {
    console.log(JSON.stringify(getCliInfo()));
    process.exit(0);
  }
  if (parsed.gitBaseRef) {
    const changes = await readLocalGitChanges({
      rootDir: parsed.rootDir,
      baseRef: parsed.gitBaseRef
    });
    console.log(JSON.stringify(changes, null, 2));
    process.exit(0);
  }
  const repositoryName = parsed.repositoryName || path.basename(path.resolve(parsed.rootDir));
  const result = await uploadSnapshot({
    apiUrl: parsed.apiUrl || process.env.PATCHWORK_API_URL || 'http://127.0.0.1:3001',
    repositoryName,
    rootDir: parsed.rootDir,
    commitSha: parsed.commitSha || null
  });
  console.log(JSON.stringify(result, null, 2));
}
