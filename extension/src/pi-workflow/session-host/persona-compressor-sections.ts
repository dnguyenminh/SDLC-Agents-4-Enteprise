/**
 * SA4E-445 / A8 — the SECTION-PRESERVING persona fallback.
 *
 * The LLM compression timed out (30 s) when three workers spawned at once on
 * a local LLM. The fallback then cut the persona at a fixed offset
 * (`persona.slice(0, targetTokens * 4)`) and lost EVERY section after the
 * first 4 800 chars — for `security-agent.md` (27 240 chars) that is 82 % of
 * the file, including the report rules.
 *
 * This fallback keeps the STRUCTURE: every markdown section keeps its
 * heading, and the body of each section is cut to an equal share of the
 * budget. A persona without headings keeps the head (unchanged behaviour).
 */
import { CHARS_PER_TOKEN } from './persona-compressor-budget.js';

/** Marker appended to every section whose body was cut. */
export const SECTION_TRUNCATED_MARKER = '…[truncated]';

/** Smallest body budget of one section (chars). */
const MIN_SECTION_BODY_CHARS = 80;

/** Split a persona into markdown sections (the heading starts a section). */
function splitSections(persona: string): string[] {
  return persona.split(/(?=\n#{1,6}\s+)/).filter((s) => s.trim().length > 0);
}

/** The heading of a section (its first line) or '' when it has none. */
function headingOf(section: string): string {
  return (section.trim().split('\n')[0] ?? '').trim();
}

/** The body of a section (everything below its heading). */
function bodyOf(section: string): string {
  const lines = section.trim().split('\n');
  return lines.slice(1).join('\n').trim();
}

/** Cut a body to `budget` chars, marking the cut. */
function fitBody(body: string, budget: number): string {
  if (!body) return '';
  if (body.length <= budget) return body;
  if (budget <= SECTION_TRUNCATED_MARKER.length) return '';
  return `${body.slice(0, budget - SECTION_TRUNCATED_MARKER.length).trimEnd()}\n${SECTION_TRUNCATED_MARKER}`;
}

/** Rebuild every section with its heading + a body that fits the budget. */
function rebuild(sections: string[], maxChars: number): string {
  const headings = sections.map(headingOf);
  const bodies = sections.map(bodyOf);
  const headingCost = headings.reduce((n, h) => n + h.length + 2, 0);
  const bodyBudget = Math.max(0, maxChars - headingCost);
  const perBody = Math.max(0, Math.floor(bodyBudget / sections.length));
  return sections
    .map((_, i) => {
      const body = fitBody(bodies[i] ?? '', perBody);
      return body ? `${headings[i]}\n${body}` : headings[i];
    })
    .join('\n\n');
}

/** Head truncation for a persona without any markdown heading. */
function headTruncate(persona: string, maxChars: number): string {
  return `${persona.slice(0, maxChars).trimEnd()}\n${SECTION_TRUNCATED_MARKER}`;
}

/**
 * Compress a persona to `targetTokens` WITHOUT an LLM, keeping every
 * markdown section heading.
 */
export function compressSectionsDeterministically(persona: string, targetTokens: number): string {
  const text = (persona ?? '').trim();
  const maxChars = Math.max(1, Math.floor(targetTokens * CHARS_PER_TOKEN));
  if (text.length <= maxChars) return text;
  const sections = splitSections(text);
  if (sections.length <= 1) return headTruncate(text, maxChars);
  return rebuild(sections, maxChars);
}
