import type { SyntaxNode, ExtractedRelationship } from '../../types.js';
import { getNodeText, getNamedChild, findNodes } from '../../ast-utils.js';
import { getBaseTypeName, resolveCallTarget } from '../common.js';
import { inferSObjectFromDML } from './helpers.js';

export function extractApexDML(
  body: SyntaxNode, source: string, filePath: string,
  callerName: string, relationships: ExtractedRelationship[],
): void {
  const dmlNodes = findNodes(body, 'dml_expression');
  for (const dml of dmlNodes) {
    const dmlType = dml.child(0);
    if (!dmlType) continue;
    const operation = getNodeText(dmlType, source).toUpperCase();
    const targetExpr = dml.child(1);
    if (!targetExpr) continue;
    const targetText = getNodeText(targetExpr, source);
    const sobject = inferSObjectFromDML(targetText);
    relationships.push({
      sourceSymbol: callerName, targetSymbol: sobject || targetText,
      kind: 'dml', filePath, line: dml.startPosition.row + 1,
      metadata: { operation },
    });
  }
}

export function extractApexSOQL(
  body: SyntaxNode, source: string, filePath: string,
  callerName: string, relationships: ExtractedRelationship[],
): void {
  const soqlNodes = findNodes(body, 'soql_expression');
  for (const soql of soqlNodes) {
    const soqlText = getNodeText(soql, source);
    const fromMatch = soqlText.match(/FROM\s+(\w+)/i);
    if (!fromMatch) continue;
    const sobject = fromMatch[1];
    const fieldsMatch = soqlText.match(/SELECT\s+(.+?)\s+FROM/i);
    const fields = fieldsMatch ? fieldsMatch[1].split(',').map(f => f.trim()) : [];
    relationships.push({
      sourceSymbol: callerName, targetSymbol: sobject,
      kind: 'soql', filePath, line: soql.startPosition.row + 1,
      metadata: { fields },
    });
  }
}

/** Push one 'calls' edge (deduplicated by caller→target). */
function pushCallEdge(
  seen: Set<string>, callerName: string, target: string,
  filePath: string, line: number, relationships: ExtractedRelationship[],
  metadata?: Record<string, unknown>,
): void {
  const key = `${callerName}->${target}`;
  if (seen.has(key)) return;
  seen.add(key);
  relationships.push({ sourceSymbol: callerName, targetSymbol: target, kind: 'calls', filePath, line, metadata });
}

/** Push the 'calls' edges of a method body (invocations + object creations). */
function extractCallEdges(
  body: SyntaxNode, source: string, filePath: string, callerName: string,
  relationships: ExtractedRelationship[],
): void {
  const seen = new Set<string>();
  for (const call of findNodes(body, 'method_invocation')) {
    const target = resolveCallTarget(call, source);
    if (target) pushCallEdge(seen, callerName, target, filePath, call.startPosition.row + 1, relationships);
  }
  for (const creation of findNodes(body, 'object_creation_expression')) {
    const typeNode = getNamedChild(creation, 'type_identifier')
      ?? getNamedChild(creation, 'scoped_type_identifier')
      ?? getNamedChild(creation, 'generic_type');
    if (!typeNode) continue;
    const target = `${getBaseTypeName(typeNode, source)}.constructor`;
    pushCallEdge(seen, callerName, target, filePath, creation.startPosition.row + 1, relationships, { constructor: true });
  }
}

export function extractApexCalls(
  body: SyntaxNode, source: string, filePath: string,
  callerName: string, relationships: ExtractedRelationship[],
): void {
  extractCallEdges(body, source, filePath, callerName, relationships);
}

/**
 * Locate the `implements ...` clause of a class declaration.
 * tree-sitter-apex names that node `interfaces` (verified against the vendored
 * grammar); `super_interfaces` is the Java-style spelling kept as a fallback.
 */
function findImplementsClause(node: SyntaxNode): SyntaxNode | null {
  return getNamedChild(node, 'interfaces') ?? getNamedChild(node, 'super_interfaces');
}

/** Push the 'inherits' edge of a superclass clause. */
function extractSuperclassEdge(
  superclass: SyntaxNode, source: string, filePath: string, className: string,
  relationships: ExtractedRelationship[],
): void {
  const typeId = getNamedChild(superclass, 'type_identifier')
    ?? getNamedChild(superclass, 'scoped_type_identifier')
    ?? getNamedChild(superclass, 'generic_type');
  if (!typeId) return;
  relationships.push({
    sourceSymbol: className, targetSymbol: getBaseTypeName(typeId, source),
    kind: 'inherits', filePath, line: typeId.startPosition.row + 1,
  });
}

/** Push the 'implements' edges of an interface clause. */
function extractImplementsEdges(
  node: SyntaxNode, source: string, filePath: string, className: string,
  relationships: ExtractedRelationship[],
): void {
  const typeList = getNamedChild(node, 'type_list');
  if (!typeList) return;
  for (let i = 0; i < typeList.namedChildCount; i++) {
    const typeNode = typeList.namedChild(i);
    if (!typeNode) continue;
    relationships.push({
      sourceSymbol: className, targetSymbol: getBaseTypeName(typeNode, source),
      kind: 'implements', filePath, line: typeNode.startPosition.row + 1,
    });
  }
}

export function extractApexInheritance(
  node: SyntaxNode, source: string, filePath: string,
  className: string, relationships: ExtractedRelationship[],
): void {
  const superclass = getNamedChild(node, 'superclass');
  if (superclass) extractSuperclassEdge(superclass, source, filePath, className, relationships);
  const interfaces = findImplementsClause(node);
  if (interfaces) extractImplementsEdges(interfaces, source, filePath, className, relationships);
}
