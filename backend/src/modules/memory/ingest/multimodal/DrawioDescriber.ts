/**
 * SA4E-473 AC-G.2 — DrawioDescriber: turns a `.drawio` file into a text description (node labels,
 * groups, edge relationships) from the XML alone. No model, no network. Handles `<mxfile>` with
 * plain or compressed (base64 + raw deflate + URL-encoded) `<diagram>` pages and a bare `<mxGraphModel>`.
 */
import { inflateRawSync } from 'zlib';
import { stripTags, decodeEntities } from '../HtmlText.js';
import { describePage, type DrawioCell } from './drawio-render.js';

/** One diagram page of the file. */
interface Page { name: string; xml: string }

/** Describe a draw.io file. @throws Error with a readable message when the XML is not a diagram. */
export function describeDrawio(fileXml: string): string {
  const pages = extractPages(fileXml);
  if (pages.length === 0) throw new Error('no <mxGraphModel> / <diagram> found');
  const parts = pages.map((p) => describePage(p.name, parseCells(p.xml)));
  const text = parts.filter((p) => p.length > 0).join('\n\n');
  if (text.trim().length === 0) throw new Error('the diagram has no labelled node or edge');
  return text;
}

/** The pages of the file: each `<diagram>` (decoded when compressed) or the bare model. */
export function extractPages(fileXml: string): Page[] {
  const pages: Page[] = [];
  const re = /<diagram\b([^>]*)>([\s\S]*?)<\/diagram>/gi;
  for (let m = re.exec(fileXml); m; m = re.exec(fileXml)) {
    const name = attr(m[1], 'name') ?? `Page ${pages.length + 1}`;
    pages.push({ name, xml: decodeDiagramBody(m[2]) });
  }
  if (pages.length === 0 && /<mxGraphModel\b/i.test(fileXml)) pages.push({ name: 'Page 1', xml: fileXml });
  return pages;
}

/** A diagram body is either XML or base64(deflateRaw(encodeURIComponent(xml))). */
function decodeDiagramBody(body: string): string {
  const trimmed = body.trim();
  if (trimmed.startsWith('<')) return trimmed;
  const inflated = inflateRawSync(Buffer.from(trimmed, 'base64')).toString('utf8');
  return decodeURIComponent(inflated);
}

/** Parse the `mxCell` / `object` tags into cells (an `object` wrapper donates its id + label). */
export function parseCells(xml: string): DrawioCell[] {
  const cells: DrawioCell[] = [];
  let wrapper: Record<string, string> | null = null;
  const re = /<(mxCell|object|UserObject)\b([^>]*?)(\/?)>/gi;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const attrs = readAttrs(m[2]);
    if (m[1].toLowerCase() !== 'mxcell') { wrapper = attrs; continue; }
    cells.push(toCell(attrs, wrapper));
    wrapper = null;
  }
  return cells;
}

/** One cell: wrapper attributes (id/label) win over the inner mxCell. */
function toCell(attrs: Record<string, string>, wrapper: Record<string, string> | null): DrawioCell {
  const id = wrapper?.id ?? attrs.id ?? '';
  const raw = wrapper?.label ?? wrapper?.value ?? attrs.value ?? '';
  return {
    id, label: stripTags(decodeEntities(raw)), parent: attrs.parent ?? '',
    source: attrs.source ?? '', target: attrs.target ?? '',
    isEdge: attrs.edge === '1', isVertex: attrs.vertex === '1',
  };
}

/** All `name="value"` pairs of a tag body (values are still entity-encoded). */
function readAttrs(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w:-]+)\s*=\s*"([^"]*)"|([\w:-]+)\s*=\s*'([^']*)'/g;
  for (let m = re.exec(body); m; m = re.exec(body)) out[m[1] ?? m[3]] = decodeEntities(m[2] ?? m[4] ?? '');
  return out;
}

/** One attribute of a tag body. */
function attr(body: string, name: string): string | undefined {
  return readAttrs(body)[name];
}
