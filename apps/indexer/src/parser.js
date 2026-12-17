import path from 'node:path';
import ts from 'typescript';

function getScriptKind(filePath) {
  const ext = path.posix.extname(filePath).toLowerCase();
  switch (ext) {
    case '.ts':
    case '.mts':
    case '.cts':
      return ts.ScriptKind.TS;
    case '.tsx':
      return ts.ScriptKind.TSX;
    case '.jsx':
      return ts.ScriptKind.JSX;
    default:
      return ts.ScriptKind.JS;
  }
}

function getLineCol(sourceFile, node) {
  const pos = node.getStart(sourceFile);
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(pos);
  return {
    line: line + 1,
    column: character + 1
  };
}

export function parseFileAst(filePath, content) {
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(filePath)
  );

  const staticImports = [];
  const dynamicConstructs = [];
  const syntaxErrors = [];

  if (Array.isArray(sourceFile.parseDiagnostics) && sourceFile.parseDiagnostics.length > 0) {
    for (const diag of sourceFile.parseDiagnostics) {
      const start = typeof diag.start === 'number' ? diag.start : 0;
      const { line, character } = sourceFile.getLineAndCharacterOfPosition(start);
      const rawMsg = ts.flattenDiagnosticMessageText(diag.messageText, ' ');
      syntaxErrors.push({
        code: 'SYNTAX_ERROR',
        severity: 'error',
        line: line + 1,
        column: character + 1,
        message: `Syntax error at ${filePath}:${line + 1}:${character + 1} (${rawMsg.slice(0, 200)})`
      });
    }
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const loc = getLineCol(sourceFile, node);
      staticImports.push({
        specifier: node.moduleSpecifier.text,
        line: loc.line,
        column: loc.column
      });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const loc = getLineCol(sourceFile, node);
      staticImports.push({
        specifier: node.moduleSpecifier.text,
        line: loc.line,
        column: loc.column
      });
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const loc = getLineCol(sourceFile, node);
        dynamicConstructs.push({
          code: 'DYNAMIC_IMPORT',
          severity: 'warning',
          line: loc.line,
          column: loc.column,
          message: `Dynamic import() at ${filePath}:${loc.line}:${loc.column} is not statically traced`
        });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        const loc = getLineCol(sourceFile, node);
        const firstArg = node.arguments[0];
        if (node.arguments.length === 1 && firstArg && ts.isStringLiteral(firstArg)) {
          staticImports.push({
            specifier: firstArg.text,
            line: loc.line,
            column: loc.column
          });
        } else {
          dynamicConstructs.push({
            code: 'DYNAMIC_REQUIRE',
            severity: 'warning',
            line: loc.line,
            column: loc.column,
            message: `Non-literal require() at ${filePath}:${loc.line}:${loc.column} is not statically traced`
          });
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return {
    staticImports,
    dynamicConstructs,
    syntaxErrors
  };
}
