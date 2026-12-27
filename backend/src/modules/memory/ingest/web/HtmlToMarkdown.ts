/**
 * SA4E-478 — HtmlToMarkdown: a DOM-free, dependency-free HTML → markdown converter for fetched pages.
 * It keeps the readable structure (title, headings, paragraphs, lists, links, code, quotes, table rows) and
 * drops everything executable or invisible (script/style/iframe/svg/comments). The result is DATA only.
 */
import { decodeEntities, stripTags } from '../HtmlText.js';

/** Elements removed together with their content. */
const DROP = /<(script|style|noscript|iframe|object|embed|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi;

/** Convert an HTML page (or pass plain text / markdown through) to markdown. */
export function htmlToMarkdown(source: string, contentType: string): string {
  if (contentType !== 'text/html' && contentType !== 'application/xhtml+xml') return source.trim();
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(source)?.[1];
  const body = convertBlocks(source.replace(/<!--[\s\S]*?-->/g, '').replace(DROP, ' '));
  const head = title && stripTags(title) ? `# ${stripTags(title)}\n\n` : '';
  return (head + body).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Block-level structure first, then inline, then strip what is left. */
function convertBlocks(html: string): string {
  let out = html;
  out = out.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, code: string) => `\n\n\`\`\`\n${code.replace(/<[^>]*>/g, '')}\n\`\`\`\n\n`);
  out = out.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, n: string, t: string) => `\n\n${'#'.repeat(Number(n))} ${stripTags(t)}\n\n`);
  out = out.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, t: string) => `\n\n> ${stripTags(t)}\n\n`);
  out = out.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, t: string) => `\n- ${inline(t)}`);
  out = out.replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (_m, row: string) => `\n| ${cells(row).join(' | ')} |`);
  out = out.replace(/<\/(p|div|section|article|ul|ol|table|header|footer|main)>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n');
  return decodeEntities(inline(out).replace(/<[^>]*>/g, ''));
}

/** Inline elements: links, code, emphasis. */
function inline(html: string): string {
  return html
    .replace(/<a\b[^>]*href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, t: string) => linkMd(href, t))
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, t: string) => `\`${stripTags(t)}\``)
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, t: string) => `**${stripTags(t)}**`)
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t: string, t: string) => `*${stripTags(t)}*`);
}

/** `[text](url)` — javascript:/data: links are reduced to their text (never a live payload). */
function linkMd(href: string, text: string): string {
  const label = stripTags(text);
  return /^\s*(?:https?:|\/|#|mailto:)/i.test(href) && label ? `[${label}](${decodeEntities(href.trim())})` : label;
}

/** The cell texts of one table row. */
function cells(row: string): string[] {
  const out: string[] = [];
  const re = /<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi;
  for (let m = re.exec(row); m; m = re.exec(row)) out.push(stripTags(m[1]).replace(/\|/g, '\\|'));
  return out;
}
