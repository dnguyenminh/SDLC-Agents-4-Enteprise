/**
 * SA4E-473 AC-G.2 — renders the parsed cells of one draw.io page as a markdown description:
 * nodes (with their group), groups with their members, and the edge relationships by label.
 */

/** One `mxCell` (HTML-stripped label). */
export interface DrawioCell {
  id: string;
  label: string;
  parent: string;
  source: string;
  target: string;
  isEdge: boolean;
  isVertex: boolean;
}

/** Describe one page; empty string when the page has no label and no edge. */
export function describePage(name: string, cells: DrawioCell[]): string {
  const byId = new Map(cells.map((c) => [c.id, c]));
  const nodes = cells.filter((c) => c.isVertex && c.label);
  const edges = cells.filter((c) => c.isEdge && (c.source || c.target || c.label));
  if (nodes.length === 0 && edges.length === 0) return '';
  const lines = [`# Diagram: ${name}`, '', ...nodeLines(nodes, byId)];
  const groups = groupLines(cells, byId);
  if (groups.length > 0) lines.push('', '## Groups', ...groups);
  if (edges.length > 0) lines.push('', '## Relationships', ...edges.map((e) => edgeLine(e, byId)));
  return lines.join('\n');
}

/** The `## Nodes` section. */
function nodeLines(nodes: DrawioCell[], byId: Map<string, DrawioCell>): string[] {
  const out = ['## Nodes'];
  for (const n of nodes) {
    const group = byId.get(n.parent);
    out.push(`- ${n.label}${group?.isVertex && group.label ? ` (in group: ${group.label})` : ''}`);
  }
  return out;
}

/** Groups = vertices that are the parent of another vertex. */
function groupLines(cells: DrawioCell[], byId: Map<string, DrawioCell>): string[] {
  const members = new Map<string, string[]>();
  for (const c of cells) {
    const parent = byId.get(c.parent);
    if (!c.isVertex || !c.label || !parent?.isVertex || !parent.label) continue;
    members.set(parent.label, [...(members.get(parent.label) ?? []), c.label]);
  }
  return [...members].map(([group, kids]) => `- ${group} contains: ${kids.join(', ')}`);
}

/** `A --> B (label)`; a dangling end is named explicitly, never dropped. */
function edgeLine(edge: DrawioCell, byId: Map<string, DrawioCell>): string {
  const end = (id: string): string => (id ? byId.get(id)?.label || `(unlabeled ${id})` : '(unconnected)');
  const label = edge.label ? ` (${edge.label})` : '';
  return `- ${end(edge.source)} --> ${end(edge.target)}${label}`;
}
