/**
 * SA4E-445 Vòng 2.5 — the COMPACTION of a `mem_search` result.
 *
 * THE MEASURED DEFECT (UAT r2): ONE `mem_search` returned 61.050 chars
 * (15.263 tokens). The 16K worker died before it wrote its report (the
 * "context overflow" of Bug 3) and the guard counted the RAW payload ⇒ the
 * 70% headroom brake measured a context that was practically EMPTY.
 *
 * THE CONTRACT: a KB search result is RE-DERIVABLE (the model can call
 * `mem_search` again with a smaller limit), so the PAYLOAD is never worth
 * the context. The compacted result keeps what the model needs to decide:
 *   - the `ID:` of every entry (⇒ `mem_get(id)` returns the full text),
 *   - the title (the summary of the entry),
 *   - the path (the `Source:` — the document the entry came from).
 * The dropped payload is offloaded to the session temp-KB (the evidence
 * survives the run — see mem-search-offload.ts).
 *
 * ONE SOURCE OF TRUTH: the tool-feedback extension (the patch that reaches
 * the transcript) and the transcript compactor call the SAME functions here —
 * the compaction can never drift from the accounting.
 *
 * SA4E-445 vá 4: the DECISION (when the payload gives way) and the ACCOUNTING
 * (what it costs) moved to `mem-search-budget.ts` — the compaction (the shape)
 * and the budget (the threshold) are two concerns.
 */
import { MEM_SEARCH_COMPACT_MAX_CHARS } from './mem-search-budget.js';

export { MEM_SEARCH_COMPACT_MAX_CHARS, MEM_SEARCH_COMPACT_MIN_CHARS } from './mem-search-budget.js';
export { estimateContextTokensOfResult, toolResultText } from './mem-search-budget.js';
export type { MemBudgetContext } from './mem-search-budget.js';

/** The tool whose result is a re-derivable KB payload. */
export const MEM_SEARCH_TOOL_NAME = 'mem_search';

/** The safe threshold of the 16K tier: chat + mem must stay below it (tokens). */
export const MEM_SEARCH_SAFE_THRESHOLD_TOKENS = 5500;

/** The marker of a compacted result (the shape is recognised by the parser). */
export const MEM_SEARCH_COMPACTED_MARKER = '[MEM_SEARCH COMPACTED]';

/** The tombstone of a result that did not fit the budget at all. */
export const MEM_SEARCH_DROPPED_MARKER =
  '[MEM_SEARCH COMPACTED] the result was dropped to fit the context budget — re-run mem_search with a smaller limit.';

/**
 * SA4E-445 Vòng 2.5 — the note that says where the dropped payload lives.
 *
 * ONE SOURCE OF TRUTH: the tool-feedback extension (the real compaction) and
 * the transcript compactor build the note with THIS function ⇒ the note can
 * never drift from the compaction.
 */
export function memOffloadNote(rawChars: number, entryId?: string): string {
  if (!entryId) return `the full payload (${rawChars} chars) was dropped (no session id)`;
  return `the full payload (${rawChars} chars) is offloaded to the session temp-KB entry ${entryId}`;
}

/** The cap of the summary of one kept entry (chars). */
const SUMMARY_MAX_CHARS = 120;

/** One entry of a `mem_search` result. */
export interface MemSearchEntry {
  id: string;
  type: string;
  source: string;
  summary: string;
}

/** The result of one compaction. */
export interface MemSearchCompaction {
  /** The text the model receives. */
  text: string;
  /** The raw text that was dropped. */
  raw: string;
  /** The number of kept entries. */
  kept: number;
  /** The raw size (chars). */
  rawChars: number;
}

/** The options of one compaction. */
export interface MemCompactOptions {
  /** The cap of the compacted text (chars). */
  maxChars?: number;
  /** Where the dropped payload lives (the note of the header). */
  offloadNote?: string;
}

const ID_RE = /\bID:\s*([^\s|]+)/;
const SOURCE_RE = /\|\s*Source:\s*([^|]+)/;
const TYPE_RE = /^\[([^\]]+)\]/;
const COMPACT_LINE_RE = /^-\s*#(\S+)\s*\|\s*(.*)$/;

/** The entry of one raw result block (the `ID:` line + the title line). */
function parseRawBlock(block: string): MemSearchEntry | undefined {
  const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const idLine = lines.find((l) => ID_RE.test(l));
  if (!idLine) return undefined;
  const id = ID_RE.exec(idLine)?.[1] ?? '';
  const source = SOURCE_RE.exec(idLine)?.[1]?.trim() ?? '';
  const titleLine = lines.find((l) => TYPE_RE.test(l)) ?? '';
  return { id, type: TYPE_RE.exec(titleLine)?.[1] ?? 'ENTRY', source, summary: titleLine.replace(TYPE_RE, '').trim() };
}

/** The entry of one compacted line (the `- #id | type | source | summary` shape). */
function parseCompactLine(line: string): MemSearchEntry | undefined {
  const m = COMPACT_LINE_RE.exec(line);
  if (!m) return undefined;
  const parts = m[2].split('|').map((p) => p.trim());
  return { id: m[1], type: parts[0] ?? '', source: parts[1] ?? '', summary: parts.slice(2).join('|').trim() };
}

/** The entries of a result (the raw shape AND the compacted shape). */
export function parseMemSearchEntries(raw: string): MemSearchEntry[] {
  if (raw.includes(MEM_SEARCH_COMPACTED_MARKER)) {
    return raw.split(/\r?\n/).map(parseCompactLine).filter((e): e is MemSearchEntry => !!e);
  }
  const entries: MemSearchEntry[] = [];
  for (const block of raw.split(/\n\s*\n/)) {
    const entry = parseRawBlock(block);
    if (entry?.id) entries.push(entry);
  }
  return entries;
}

/** One kept line of a compacted result. */
function entryLine(entry: MemSearchEntry): string {
  const src = entry.source ? ` | ${entry.source}` : '';
  const summary = entry.summary.length > SUMMARY_MAX_CHARS
    ? `${entry.summary.slice(0, SUMMARY_MAX_CHARS - 3)}...` : entry.summary;
  return `- #${entry.id} | ${entry.type}${src}${summary ? ` | ${summary}` : ''}`;
}

/** The lines that fit the budget (the BEST matches first — the order is by score). */
function fitLines(lines: string[], maxChars: number): string[] {
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    if (used + line.length + 1 > maxChars) break;
    kept.push(line);
    used += line.length + 1;
  }
  return kept;
}

/** The header of a compacted result (the count + where the payload lives). */
function compactedHeader(kept: number, total: number, note: string): string {
  const scope = kept < total ? `${kept}/${total} entries kept (the rest are in the temp-KB)` : `${kept} entries`;
  return `${MEM_SEARCH_COMPACTED_MARKER} ${scope} — ${note}.`;
}

/** The fallback text of a result whose shape was NOT recognised. */
function unparsedText(raw: string, note: string): string {
  return `${MEM_SEARCH_COMPACTED_MARKER} the result shape was not recognised — ${note}.\n${raw.slice(0, 400)}`;
}

/** The compacted result (the ID + the title + the path of every entry). */
export function compactMemSearchText(raw: string, opts: MemCompactOptions = {}): MemSearchCompaction {
  const note = opts.offloadNote ?? 'the full payload was offloaded to the session temp-KB';
  const entries = parseMemSearchEntries(raw);
  if (!entries.length) {
    return { text: unparsedText(raw, note), raw, kept: 0, rawChars: raw.length };
  }
  const maxChars = opts.maxChars ?? MEM_SEARCH_COMPACT_MAX_CHARS;
  const kept = fitLines(entries.map(entryLine), Math.max(0, maxChars - 200));
  const header = compactedHeader(kept.length, entries.length, note);
  const text = [header, 'Use mem_get(id) for the full text of ONE entry.', ...kept].join('\n');
  return { text, raw, kept: kept.length, rawChars: raw.length };
}
