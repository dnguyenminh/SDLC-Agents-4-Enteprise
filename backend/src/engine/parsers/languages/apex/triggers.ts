import type { SyntaxNode, ExtractedSymbol, ExtractedRelationship } from '../../types.js';
import { getNodeText, getNodeRange, getNamedChild, findNodes } from '../../ast-utils.js';
import { extractTriggerEvents } from './helpers.js';
import { extractApexCalls, extractApexDML, extractApexSOQL } from './relationships.js';
import { extractDeclarations } from './declarations.js';

/** Push the trigger symbol (kind: 'trigger') and its 'trigger-on' edge. */
function pushTriggerEdges(
  name: string, sobject: string, events: string[], range: { startLine: number; endLine: number },
  filePath: string, symbols: ExtractedSymbol[], relationships: ExtractedRelationship[],
): void {
  symbols.push({
    name, kind: 'trigger', filePath,
    startLine: range.startLine, endLine: range.endLine,
    signature: `trigger ${name} on ${sobject} (${events.join(', ')})`,
    modifiers: ['trigger'], isExported: true,
  });
  relationships.push({
    sourceSymbol: name, targetSymbol: sobject,
    kind: 'trigger-on', filePath, line: range.startLine,
    metadata: { events },
  });
}

/** Extract the edges of the trigger body (calls / dml / soql). */
function extractTriggerBodyEdges(
  body: SyntaxNode, source: string, filePath: string, name: string,
  relationships: ExtractedRelationship[],
): void {
  extractApexCalls(body, source, filePath, name, relationships);
  extractApexDML(body, source, filePath, name, relationships);
  extractApexSOQL(body, source, filePath, name, relationships);
}

export function extractTrigger(
  root: SyntaxNode, source: string, filePath: string,
  symbols: ExtractedSymbol[], relationships: ExtractedRelationship[],
): void {
  const triggerNodes = findNodes(root, 'trigger_declaration');
  if (triggerNodes.length === 0) {
    extractDeclarations(root, source, filePath, null, symbols, relationships);
    return;
  }
  const triggerNode = triggerNodes[0];
  const nameNode = getNamedChild(triggerNode, 'identifier');
  if (!nameNode) return;
  const name = getNodeText(nameNode, source);
  const objectNode = triggerNode.namedChild(1);
  const sobject = objectNode ? getNodeText(objectNode, source) : 'Unknown';
  const events = extractTriggerEvents(triggerNode, source);
  pushTriggerEdges(name, sobject, events, getNodeRange(triggerNode), filePath, symbols, relationships);
  const body = getNamedChild(triggerNode, 'trigger_body') ?? getNamedChild(triggerNode, 'block');
  if (body) extractTriggerBodyEdges(body, source, filePath, name, relationships);
}
