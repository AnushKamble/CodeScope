import path from 'node:path';
import { ALLOWED_EXTENSIONS } from '@patchwork/contracts';

const TS_TO_JS_CANDIDATES = {
  '.js': ['.js', '.ts', '.tsx'],
  '.jsx': ['.jsx', '.tsx'],
  '.mjs': ['.mjs', '.mts'],
  '.cjs': ['.cjs', '.cts']
};

export const DEFAULT_ALIASES = Object.freeze({
  '@/': 'src/',
  '~/': 'src/'
});

function buildCandidates(basePosix) {
  const ext = path.posix.extname(basePosix);
  const candidates = [];

  if (ext) {
    candidates.push(basePosix);
    const mapped = TS_TO_JS_CANDIDATES[ext];
    if (mapped) {
      const stem = basePosix.slice(0, -ext.length);
      for (const altExt of mapped) {
        if (altExt !== ext) {
          candidates.push(`${stem}${altExt}`);
        }
      }
    }
  } else {
    for (const allowedExt of ALLOWED_EXTENSIONS) {
      candidates.push(`${basePosix}${allowedExt}`);
    }
    for (const allowedExt of ALLOWED_EXTENSIONS) {
      candidates.push(`${basePosix}/index${allowedExt}`);
    }
  }

  return candidates;
}

export function resolveModuleSpecifier(fromPath, specifier, fileMap, aliases = DEFAULT_ALIASES) {
  let targetBase = null;
  let isLocalOrAlias = false;

  if (specifier.startsWith('./') || specifier.startsWith('../') || specifier === '.' || specifier === '..') {
    isLocalOrAlias = true;
    const fromDir = path.posix.dirname(fromPath);
    targetBase = path.posix.normalize(path.posix.join(fromDir, specifier));
  } else {
    for (const [prefix, replacement] of Object.entries(aliases)) {
      if (specifier.startsWith(prefix)) {
        isLocalOrAlias = true;
        targetBase = path.posix.normalize(`${replacement}${specifier.slice(prefix.length)}`);
        break;
      }
    }
  }

  if (!isLocalOrAlias) {
    return {
      resolved: false,
      external: true,
      targetFile: null
    };
  }

  if (targetBase.startsWith('../') || targetBase.startsWith('/')) {
    return {
      resolved: false,
      external: false,
      targetFile: null
    };
  }

  const candidates = buildCandidates(targetBase);
  for (const candidate of candidates) {
    const match = fileMap.get(candidate);
    if (match) {
      return {
        resolved: true,
        external: false,
        targetFile: match
      };
    }
  }

  return {
    resolved: false,
    external: false,
    targetFile: null
  };
}
