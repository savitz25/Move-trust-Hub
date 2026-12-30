/**
 * Static scan for writes to companies.fmcsa_raw (used by fmcsa-raw-write.guard.test.ts).
 * Finds, in every tracked source file, the places that could set fmcsa_raw whatever the
 * variable is called: object-literal keys (`fmcsa_raw: x`, `{ fmcsa_raw }`,
 * `['fmcsa_raw']: x`), property assignments (`x.fmcsa_raw = …`, `x['fmcsa_raw'] = …`),
 * and SQL text in string literals (`SET fmcsa_raw`, `fmcsa_raw = …`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

export type FmcsaRawWriteSite = {
  file: string;
  line: number;
  kind: 'object-key' | 'assignment' | 'sql-text';
  text: string;
};

const SQL_WRITE = /\bSET\s+fmcsa_raw\b|(?<![.>'"\w])fmcsa_raw\s*=(?!=)/i;

function propertyNameText(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) {
    return name.text;
  }
  if (ts.isComputedPropertyName(name) && ts.isStringLiteralLike(name.expression)) {
    return name.expression.text;
  }
  return null;
}

function isFmcsaRawTarget(node: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(node)) return node.name.text === 'fmcsa_raw';
  if (ts.isElementAccessExpression(node)) {
    return ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === 'fmcsa_raw';
  }
  return false;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 160);
}

export function scanFileForFmcsaRawWrites(root: string, file: string): FmcsaRawWriteSite[] {
  const source = readFileSync(join(root, file), 'utf8');
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : file.match(/\.[cm]?js$/) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const sites: FmcsaRawWriteSite[] = [];
  const push = (node: ts.Node, k: FmcsaRawWriteSite['kind']) => {
    sites.push({
      file,
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      kind: k,
      text: oneLine(node.getText(sf)),
    });
  };
  const visit = (node: ts.Node) => {
    if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && ts.isObjectLiteralExpression(node.parent)) {
      if (propertyNameText(node.name) === 'fmcsa_raw') push(node, 'object-key');
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      isFmcsaRawTarget(node.left)
    ) {
      push(node, 'assignment');
    } else if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
      const text = ts.isTemplateExpression(node) ? node.getText(sf) : node.text;
      if (SQL_WRITE.test(text)) push(node, 'sql-text');
      if (ts.isTemplateExpression(node)) return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return sites;
}
