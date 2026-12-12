/**
 * SA4E-445 Vòng 6.2 (HM2) — the TEXT side of the rolling fold.
 *
 * Three concerns of the fold that are pure TEXT (no LLM, no budget):
 *   1. the COLLECTION of the thinking blocks of a session (the Temp-KB
 *      entries — READ-ONLY, never offloaded, cleared or written);
 *   2. the GROUNDING of the folded text (a citation of a file the worker did
 *      NOT read is a hallucination ⇒ it is demoted, never kept as a fact);
 *   3. the PROMPT of one fold pass (the running summary + the next chunk).
 *
 * (Split out of worker-compaction-rolling-fold.ts — one concern per file.)
 */
import { getOrCreateTempKbStore, hashCompactionKey } from '../session-host/temp-kb-compaction-store.js';

/** The header of the demoted (unverified) lines of a folded text. */
export const COMPACT_OPEN_QUESTIONS_HEADER = 'Open questions — NOT verified';

/** The thinking blocks without duplicates (the SAME content is kept once). */
export function dedupeBlocks(blocks: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of blocks) {
    const text = (raw ?? '').trim();
    if (!text) continue;
    const key = hashCompactionKey('thinking', text);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

/** The thinking blocks of a worker session (the Temp-KB entries — READ-ONLY). */
export function collectThinkingBlocks(sessionId?: string, workspaceRoot?: string): string[] {
  if (!sessionId) return [];
  try {
    const store = getOrCreateTempKbStore(sessionId, workspaceRoot);
    return dedupeBlocks(store.getEntries('thinking').map((e) => e.rawContent ?? ''));
  } catch {
    return [];
  }
}

/** The comparable form of a path (the separators + the case). */
function normalizePath(file: string): string {
  return (file ?? '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}

/**
 * A `file:line` citation — the GLOBAL regex (the folded text is scanned).
 *
 * SA4E-445 Vòng 6.2 (TA fix F7): the extension is ANY `\.[A-Za-z][\w]*`
 * (the old list missed `.mts`, `.cts`, `.mjs` variants…) and the files
 * WITHOUT an extension that matter are listed explicitly (`Dockerfile`,
 * `Makefile`, `LICENSE`, `README`, `CODEOWNERS`). A Windows path
 * (`C:\dir\src\a.ts:12`) is matched too (the separators are in the class).
 *
 * SA4E-445 Vòng 6.2.1: the path part is BOUNDED (`{1,260}`) — the class
 * contains `.`, so an UNBOUNDED `+` lets the engine swallow the dots and then
 * backtrack character by character at EVERY start position ⇒ O(n²) on a text
 * that holds no dot at all (a 40.000-char reply ⇒ ~1,45 s per scan, the real
 * cause of the slow fold of HM2-3). The bound keeps the scan linear while
 * preserving the semantics: a path longer than 260 chars does not exist in
 * practice (and the differential check over 53 MB of real workspace text found
 * ZERO divergence in the citations detected).
 */
const CITATION_RE = /([\w.@/\\-]{1,260}\.[A-Za-z][\w]*|Dockerfile|Makefile|LICENSE|README|CODEOWNERS):(\d+)/g;

/**
 * True when the citation names one of the files the worker REALLY read.
 *
 * The allow-list holds the RELATIVE paths of the evidence ledger; the model
 * often writes the ABSOLUTE path of the same file (`C:\dir\src\a.ts:12`) ⇒
 * the match is a SUFFIX match (`citation === entry` OR
 * `citation.endsWith('/' + entry)`) — a file the worker read is NEVER
 * demoted because of the way it was written.
 */
function isAllowed(citation: string, allow: ReadonlySet<string>): boolean {
  if (allow.has(citation)) return true;
  for (const entry of allow) {
    if (entry && citation.endsWith(`/${entry}`)) return true;
  }
  return false;
}

/**
 * True when the line cites a file that is NOT in the verified list.
 *
 * An EMPTY allow-list keeps the demote behaviour (nothing was verified ⇒
 * every citation is unverified — the honest answer is "Open questions").
 */
function citesUnknownFile(text: string, allow: ReadonlySet<string>): boolean {
  for (const match of text.matchAll(CITATION_RE)) {
    if (!isAllowed(normalizePath(match[1] ?? ''), allow)) return true;
  }
  return false;
}

/**
 * Move every line that cites an UNVERIFIED file to the open-questions bucket.
 *
 * The folded text may only cite a file the worker REALLY read; a citation of
 * an unknown file is a hallucination ⇒ it is demoted, never dropped silently.
 *
 * SA4E-445 Vòng 6.2 (HM2): the header of the bucket is SKIPPED while the text
 * is scanned (a second fold pass saw the header of the first one ⇒ TWO
 * headers), and a demoted bullet is never doubled (`- - Saw fake.ts:10`).
 */
export function enforceGrounding(folded: string, files: readonly string[]): string {
  const allow = new Set(files.map((f) => normalizePath(f)));
  const kept: string[] = [];
  const open: string[] = [];
  for (const line of (folded ?? '').split(/\r?\n/)) {
    const text = line.trim();
    if (!text || text === COMPACT_OPEN_QUESTIONS_HEADER) continue;
    if (citesUnknownFile(text, allow)) open.push(text);
    else kept.push(text);
  }
  if (open.length > 0) kept.push(COMPACT_OPEN_QUESTIONS_HEADER, ...open.map(toBullet));
  return kept.join('\n');
}

/** The bullet form of ONE demoted line (never `- - `). */
function toBullet(line: string): string {
  return line.startsWith('- ') ? line : `- ${line}`;
}

/** The output rules of ONE fold pass (the model must obey them). */
const FOLD_OUTPUT_RULES = [
  'Output rules:',
  '- keep every file:line citation, symbol name and "DECISION:" line VERBATIM',
  '- cite ONLY a file from FILES READ; anything else goes to "Open questions — NOT verified"',
  '- no preamble, no closing remarks, at most 12 lines',
];

/** The prompt of ONE fold pass (the running summary + the next chunk). */
export function buildFoldPrompt(summary: string | undefined, chunk: string, files: readonly string[]): string {
  // SA4E-445 Vòng 6.2 (HM2): the file list is capped (12) — the same cap the
  // digest prompt uses (a long list would eat the budget of the chunk).
  const list = files.length ? files.slice(0, 12).join(', ') : '(none)';
  const prior = (summary ?? '').trim() || '(nothing folded yet)';
  return [
    'You are folding the working memory of a code-review agent into a shorter form.',
    'Keep ONLY what must not be lost: conclusions, decisions, constraints, risks, file citations.',
    '',
    `FILES READ (the ONLY files you may cite): ${list}`,
    '',
    'RUNNING SUMMARY:',
    prior,
    '',
    'NEW CHUNK:',
    chunk,
    '',
    ...FOLD_OUTPUT_RULES,
  ].join('\n');
}
