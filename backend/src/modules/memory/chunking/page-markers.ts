/**
 * page-markers — the source page of a chunk (SA4E-460 AC1.1 `page`).
 *
 * The convert tools that turn PDF/DOCX into text are external MCP servers; the
 * only page information that survives is a marker in their output:
 *   - a form feed `\f` between pages (pdftotext-style extractors);
 *   - `<!-- page break -->` / `<!-- page_break -->` (docling-style placeholder);
 *   - an explicit `<!-- page: N -->` / `<!-- Page N -->` comment.
 * A text WITHOUT any marker (markdown, plain text, converters that drop the
 * pagination) has no page: `null` is returned, never a fabricated number.
 */
const BREAK_MARKER = /\f|<!--\s*page[ _-]?break\s*-->/gi;
const EXPLICIT_MARKER = /<!--\s*page:?\s*(\d{1,6})\s*-->/gi;

/** One marker position: an explicit page number, or a break (page + 1). */
interface Marker { offset: number; page: number | null }

/** All markers of the text, ordered by offset. */
function readMarkers(text: string): Marker[] {
  const markers: Marker[] = [];
  for (const m of text.matchAll(BREAK_MARKER)) markers.push({ offset: m.index ?? 0, page: null });
  for (const m of text.matchAll(EXPLICIT_MARKER)) markers.push({ offset: m.index ?? 0, page: Number(m[1]) });
  return markers.sort((a, b) => a.offset - b.offset);
}

/**
 * The page in force at each offset of the text.
 * @param text - the (masked) converted text
 * @param offsets - the chunk start offsets (from `locateChunkOffsets`)
 * @returns one page per offset; all `null` when the text carries no marker
 */
export function pagesAt(text: string, offsets: readonly number[]): Array<number | null> {
  const markers = readMarkers(text);
  if (markers.length === 0) return offsets.map(() => null);
  return offsets.map((offset) => pageBefore(markers, offset));
}

/** Walk the markers before the offset: page 1 at the start, +1 per break, N per explicit marker. */
function pageBefore(markers: readonly Marker[], offset: number): number {
  let page = 1;
  for (const marker of markers) {
    if (marker.offset > offset) break;
    page = marker.page ?? page + 1;
  }
  return page;
}
