import { parseFileAst } from './parser.js';
import { DEFAULT_ALIASES, resolveModuleSpecifier } from './resolver.js';
import { DEFAULT_TEST_CONVENTIONS, isTestFile } from './test-discovery.js';

export function analyzeSnapshot(files, options = {}) {
  const testConventions = options.testConventions ?? DEFAULT_TEST_CONVENTIONS;
  const aliases = options.aliases ?? DEFAULT_ALIASES;

  const fileMap = new Map();
  const testSet = new Set();

  for (const file of files) {
    fileMap.set(file.path, file);
    if (isTestFile(file.path, testConventions)) {
      testSet.add(file.id);
    }
  }

  const fileUpdates = [];
  const edges = [];
  const issues = [];
  let hasErrorOrWarning = false;
  let errorFileCount = 0;

  for (const file of files) {
    const isTest = testSet.has(file.id);
    const parsed = parseFileAst(file.path, file.content);

    for (const err of parsed.syntaxErrors) {
      hasErrorOrWarning = true;
      issues.push({
        fileId: file.id,
        code: err.code,
        severity: err.severity,
        message: err.message
      });
    }

    for (const dyn of parsed.dynamicConstructs) {
      hasErrorOrWarning = true;
      issues.push({
        fileId: file.id,
        code: dyn.code,
        severity: dyn.severity,
        message: dyn.message
      });
    }

    for (const imp of parsed.staticImports) {
      const resolution = resolveModuleSpecifier(file.path, imp.specifier, fileMap, aliases);
      const edgeKind = isTest ? 'test_imports' : 'imports';

      if (resolution.resolved && resolution.targetFile) {
        edges.push({
          sourceFileId: file.id,
          targetFileId: resolution.targetFile.id,
          unresolvedSpecifier: null,
          kind: edgeKind,
          parserSource: 'ts-ast',
          confidence: 'direct_static',
          evidenceLine: imp.line,
          evidenceColumn: imp.column
        });
      } else {
        edges.push({
          sourceFileId: file.id,
          targetFileId: null,
          unresolvedSpecifier: imp.specifier,
          kind: edgeKind,
          parserSource: 'ts-ast',
          confidence: 'incomplete_context',
          evidenceLine: imp.line,
          evidenceColumn: imp.column
        });

        if (!resolution.external) {
          hasErrorOrWarning = true;
          issues.push({
            fileId: file.id,
            code: 'UNRESOLVED_IMPORT',
            severity: 'warning',
            message: `Unresolved local import "${imp.specifier}" at ${file.path}:${imp.line}:${imp.column}`
          });
        }
      }
    }

    let parseState = 'parsed';
    if (parsed.syntaxErrors.length > 0) {
      parseState = parsed.staticImports.length > 0 ? 'partial' : 'error';
      if (parseState === 'error') {
        errorFileCount += 1;
      }
    } else if (parsed.dynamicConstructs.length > 0) {
      parseState = 'partial';
    }

    fileUpdates.push({
      fileId: file.id,
      isTest,
      parseState
    });
  }

  let state = 'completed';
  if (files.length > 0 && errorFileCount === files.length) {
    state = 'failed';
  } else if (hasErrorOrWarning) {
    state = 'partial';
  }

  return {
    state,
    fileUpdates,
    edges,
    issues
  };
}
