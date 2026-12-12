/**
 * SA4E-445 — the draw.io XML primitives of the delegation plan diagrams.
 */
export const TASK_FILL = 'fillColor=#dae8fc;strokeColor=#6c8ebf;';
export const ROLE_FILL = 'fillColor=#d5e8d4;strokeColor=#82b366;';
export const KB_FILL = 'fillColor=#e1d5e7;strokeColor=#9673a6;';
export const SYNTH_FILL = 'fillColor=#ffe6cc;strokeColor=#d79b00;';

/** XML-escape a diagram label. */
export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** A draw.io vertex cell. */
export function makeVertex(id: string, value: string, x: number, y: number, w: number, h: number, style: string): string {
  return `<mxCell id="${id}" value="${esc(value)}" style="${style}" vertex="1" parent="1">` +
    `<mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`;
}

/** A draw.io edge cell. */
export function makeEdge(id: string, from: string, to: string, label = ''): string {
  const val = label ? ` value="${esc(label)}"` : '';
  return `<mxCell id="${id}"${val} style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=block;" edge="1" parent="1" source="${from}" target="${to}">` +
    `<mxGeometry relative="1" as="geometry"/></mxCell>`;
}

/** Wrap the cells into a complete draw.io graph model. */
export function wrapGraph(cells: readonly string[]): string {
  return `<mxGraphModel dx="800" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" math="0" shadow="0">` +
    `<root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel>`;
}
