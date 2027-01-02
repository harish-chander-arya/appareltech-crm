import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = dir + '/' + entry.name;
    return entry.isDirectory() ? sources(path) : /\.[cm]?[jt]sx?$/.test(path) ? [path] : [];
  });
}

function imports(file: string): string[] {
  const result: string[] = [];
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) result.push(node.moduleSpecifier.text);
    }
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) result.push(arg.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return result;
}

function target(file: string, name: string) {
  if (!name.startsWith('.') && !name.startsWith('@/')) return name;
  const absolute = name.startsWith('@/') ? resolve(name.slice(2)) : resolve(dirname(file), name);
  return relative(process.cwd(), absolute).replaceAll('\\', '/');
}

test('existing entries do not depend on foundation', () => {
  for (const file of [...['app', 'components', 'lib', 'scripts', 'prisma', 'types'].flatMap(sources),
    'next.config.ts', 'tailwind.config.ts', 'postcss.config.js']) {
    for (const name of imports(file)) {
      assert.doesNotMatch(target(file, name), /^(shared|modules|tests)\//i, file + ' imports ' + name);
    }
  }
});

test('foundation has only approved layer dependencies', () => {
  for (const file of [...sources('shared'), ...sources('modules/security')]) {
    if (file.includes('/tests/')) continue;
    for (const name of imports(file)) {
      const dependency = target(file, name);
      const allowed = file.startsWith('shared/server/')
        ? /^(shared\/(contracts|server)\/|modules\/security\/contracts\/|node:crypto$|zod$)/
        : /^(modules\/security\/contracts\/|shared\/contracts\/|zod$)/;
      assert.match(dependency, allowed, file + ' imports ' + name);
    }
  }
});
