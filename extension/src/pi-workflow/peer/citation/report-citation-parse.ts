/** SA4E-445 JJ31/Q3 — extract and normalize file paths cited in a report block.
 *  Looks for markdown-style citations like `file:line` or `**file:line**` or
 *  reference links such as `[file:line]`. Returns PATHS ONLY (no :line suffix,
 *  no markdown brackets), normalized for ledger comparison.
 */
export function extractCitedFiles(block: string): string[] {
  const out: string[] = [];
  // Match `file:line` patterns (e.g. `backend/src/foo.ts:42`) or `**file:line**`
  const re1 = /[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+:\s*\d+/g;
  const re2 = /\*\*[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+:\s*\d+\*\*/g;
  const re3 = /\[[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+:\s*\d+\]/g;
  let m: RegExpExecArray | null;
  // Strip :line suffix and markdown brackets from each match
  const stripLineAndMarkdown = (s: string) =>
    s
      .replace(/\[/g, '')
      .replace(/\]/g, '')
      .replace(/\*\*/g, '')
      .replace(/:\s*\d+$/, '');
  while ((m = re1.exec(block)) !== null) out.push(stripLineAndMarkdown(m[0]));
  while ((m = re2.exec(block)) !== null) out.push(stripLineAndMarkdown(m[0]));
  while ((m = re3.exec(block)) !== null) out.push(stripLineAndMarkdown(m[0]));
  // Remove duplicates while preserving order
  const seen = new Set<string>();
  return out.filter((f) => !seen.has(f) && seen.add(f));
}

/** Refs ending in a source extension are files (same list as finding-round-conflict). */
const FILE_LIKE = /\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh)$/i;

/** Windows paths are case-insensitive — the comparison follows the file system. */
const CASE_INSENSITIVE = process.platform === 'win32';

/** Compare two paths (case-insensitive on Windows, exact elsewhere). */
function samePath(a: string, b: string): boolean {
  return CASE_INSENSITIVE ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * Strip the `:line` suffix from a cited file path for ledger comparison.
 * `a.ts: 42` → `a.ts`; `a.ts:1-92` → `a.ts`; `.\a.ts` → `a.ts`; `a\b.ts` → `a/b.ts`.
 */
export const normalizeCitedFile = (f: string) =>
  f.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/:\s*\d+(?:-\d+)?$/, '');

/** True when one path is the suffix of the other (`a/b.ts` ↔ `b.ts`). */
function suffixRelated(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return CASE_INSENSITIVE
    ? long.toLowerCase().endsWith(`/${short.toLowerCase()}`)
    : long.endsWith(`/${short}`);
}

/**
 * True when EXACTLY ONE ledger path is the same file at another depth
 * (`ExprOperators.ts` ↔ `backend/src/modules/pega/expression/ExprOperators.ts`).
 * Same relation as `refsMatch` of finding-round-conflict.ts — two files whose
 * paths are suffix-related are the same file; the uniqueness requirement keeps
 * two same-named files in different directories AMBIGUOUS (⇒ still unread).
 */
function uniqueSuffixMatch(cited: string, ledgerFiles: string[]): boolean {
  if (!FILE_LIKE.test(cited)) return false;
  const matches = ledgerFiles.filter((l) => FILE_LIKE.test(l) && suffixRelated(cited, l));
  return matches.length === 1;
}

/** True when the cited path is one of the ledger paths (exact or suffix match). */
function isInLedger(cited: string, ledgerFiles: string[]): boolean {
  if (ledgerFiles.some((l) => samePath(l, cited))) return true;
  return uniqueSuffixMatch(cited, ledgerFiles);
}

/**
 * SA4E-445 KK3-hotfix — the DISTINCT ledger paths (first occurrence wins).
 *
 * THE DEFECT: the evidence ledger holds ONE entry per READ RANGE — a worker
 * that read `exprEmit.ts` at two ranges produced TWO entries with the SAME
 * `file`. `uniqueSuffixMatch` demands EXACTLY ONE suffix match, so the
 * duplicated ledger path made an ALREADY READ file look UNREAD ⇒ the host
 * pinned a FALSE "not read this session" GAP on it (UAT: the worker read
 * `exprEmit.ts` twice, then cited `exprEmit.ts:100` ⇒ false GAP).
 *
 * THE KEY: case-insensitive on Windows (`f.toLowerCase()` — the file system
 * is), verbatim elsewhere. The dedupe happens BEFORE every comparison.
 *
 * THE ANTI-FORGERY RULE IS UNTOUCHED: two DIFFERENT files with the same
 * basename (`a/ExprOperators.ts` + `b/ExprOperators.ts`) stay two entries ⇒
 * the citation stays AMBIGUOUS ⇒ still `unread`.
 */
function dedupeLedgerFiles(files: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const file of files) {
    const key = CASE_INSENSITIVE ? file.toLowerCase() : file;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(file);
  }
  return out;
}

/** SA4E-445 JJ31/Q3 — check whether cited files exist in the ledger.
 *  A file is "in the ledger" if any entry has `found: true` and matching `file`.
 *  Normalizes both cited files and ledger paths (strips `:line` suffix) before
 *  comparison — tolerant of input with or without line numbers.
 *  SA4E-445 KK3-hotfix: the ledger paths are DEDUPED first (one entry per read
 *  RANGE ⇒ the same file twice) — otherwise a file the worker really read
 *  looked UNREAD and the host pinned a false GAP on it.
 *  Returns the list of cited files that are NOT in the ledger (unread files).
 *  Unread paths are normalized (no :line) for downstream use.
 */
export function citedFilesNotInLedger(citedFiles: string[], ledgerEntries: Array<{ file: string; found: boolean }>): { unread: string[]; normalized: string[] } {
  const ledgerFiles = dedupeLedgerFiles(
    ledgerEntries.filter((e) => e.found).map((e) => normalizeCitedFile(e.file)),
  );
  const normalized = citedFiles.map(normalizeCitedFile);
  const unread = normalized.filter((f) => !isInLedger(f, ledgerFiles));
  return { unread, normalized };
}
