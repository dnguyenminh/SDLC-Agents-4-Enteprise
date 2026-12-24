/**
 * HtmlText — tiny DOM-free text helpers shared by the draw.io describer (SA4E-473) and the
 * HTML→markdown converter (SA4E-478): entity decoding and tag stripping.
 */

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-',
  hellip: '...', copy: '(c)', laquo: '<<', raquo: '>>', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"',
};

/** Decode the named + numeric HTML entities (unknown entities are kept verbatim). */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') return codePoint(body, whole);
    return NAMED[body.toLowerCase()] ?? whole;
  });
}

/** One numeric entity → character; an invalid code point keeps the entity text. */
function codePoint(body: string, whole: string): string {
  const hex = body[1].toLowerCase() === 'x';
  const n = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
  if (!Number.isFinite(n) || n < 1 || n > 0x10ffff) return whole;
  return String.fromCodePoint(n);
}

/** Strip the tags of an HTML label: `<br>` / block ends become a space, entities decode, spaces collapse. */
export function stripTags(html: string): string {
  const spaced = html.replace(/<\s*(?:br|\/p|\/div|\/li|\/tr)\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '');
  return decodeEntities(spaced).replace(/\s+/g, ' ').trim();
}
