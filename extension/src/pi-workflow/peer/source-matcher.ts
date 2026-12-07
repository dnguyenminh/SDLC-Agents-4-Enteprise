/**
 * SA4E-445 fix #5 — find a QUOTED SPAN inside a real source file.
 *
 * The line-content check needs two things: the code spans a finding quotes
 * (its evidence) and the place where those spans live in the real file.
 *
 * The match is WHITESPACE-INSENSITIVE on purpose: a worker quotes
 * `.then(() => true).catch(() => false)` while the source splits it over
 * two lines — the quote must still be found. The stripped text keeps the
 * offset of every character, so the original line number is never lost.
 */
import * as fs from 'node:fs';

/** A quoted code span — the worker's own evidence. */
const BACKTICK_RE = /`([^`\n]{3,200})`/g;

/** An ellipsis stands for the omitted middle of a quote. */
const ELLIPSIS_RE = /\.\.\.|…/g;

/** Minimum length of an evidence anchor (short spans are too generic). */
const MIN_ANCHOR = 10;

/** A file-like span (a path) — never an evidence anchor. */
const FILE_LIKE = /\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh)$|[\/\\]/i;

/** Max file size read for the drift check (1.5 MB). */
const MAX_BYTES = 1_500_000;

/** The file content prepared for anchor matching. */
export interface Source {
  /** The whitespace-free file text (the anchor is matched against it). */
  stripped: string;
  /** The original offset of every stripped character. */
  offsets: number[];
  /** The original offset of every line start. */
  starts: number[];
}

/** Read the file as raw text + the whitespace-free form used for matching. */
export function readSource(abs: string): Source | null {
  let raw: string;
  try {
    if (fs.statSync(abs).size > MAX_BYTES) return null;
    raw = fs.readFileSync(abs, 'utf8');
  } catch { return null; }
  let stripped = '';
  const offsets: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (/\s/.test(raw[i]!)) continue;
    stripped += raw[i];
    offsets.push(i);
  }
  const starts = [0];
  for (let i = 0; i < raw.length; i++) if (raw[i] === '\n') starts.push(i + 1);
  return { stripped, offsets, starts };
}

/** The 1-based line of an original offset. */
export function lineAt(src: Source, offset: number): number {
  let lo = 0;
  let hi = src.starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (src.starts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** The lines of the file that contain the anchor. */
export function matchLines(src: Source, anchor: string): number[] {
  const needle = anchor.replace(/\s+/g, '');
  if (!needle) return [];
  const hits = new Set<number>();
  let from = 0;
  for (;;) {
    const at = src.stripped.indexOf(needle, from);
    if (at < 0) break;
    hits.add(lineAt(src, src.offsets[at]!));
    from = at + needle.length;
  }
  return [...hits];
}

/** A span that is a path / file citation — never an evidence anchor. */
function isPathSpan(raw: string): boolean {
  return FILE_LIKE.test(raw) || /:\d/.test(raw);
}

/** Split a quote at its ellipsis — the longest half is the anchor. */
function anchorParts(raw: string): string[] {
  const parts = raw.split(ELLIPSIS_RE).map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) return parts;
  return [parts.reduce((a, b) => (b.length > a.length ? b : a))];
}

/** Normalize an anchor: trim, drop trailing punctuation and call parens. */
function normalizeAnchor(part: string): string {
  return part.trim().replace(/[;,]+$/, '').trim().replace(/\(\)$/, '').trim();
}

/**
 * A fenced code block (``` … ```) — the worker pasted the REAL code.
 *
 * SA4E-445 live `9b9af7b5` (P0): the worker pasted the 4 cited lines into a
 * fenced block (`23: for (const input of inputs) { … }`) — the inline-backtick
 * scanner never saw them ⇒ the ONLY anchor was an ILLUSTRATIVE example
 * (`#a + #b + #a`) ⇒ the code looked fabricated ⇒ 2 real findings were wiped.
 */
const FENCE_RE = /```[^\n]*\n([\s\S]*?)```/g;

/** The line-number prefix `read_code_block` prints (`23: for (…)`). */
const LINE_PREFIX_RE = /^\s*\d+:\s*/;

/** A comment / blank line is never executable evidence. */
const COMMENT_OR_BLANK_RE = /^\s*(?:$|\/\/|\/\*|\*|\*\/|#)/;

/** The anchors of ONE fenced code block (the real code the worker pasted). */
function fencedAnchors(text: string): string[] {
  const out: string[] = [];
  for (const block of text.matchAll(FENCE_RE)) {
    for (const line of (block[1] ?? '').split('\n')) {
      const code = line.replace(LINE_PREFIX_RE, '').trim();
      if (code.length < MIN_ANCHOR || COMMENT_OR_BLANK_RE.test(code)) continue;
      out.push(normalizeAnchor(code));
    }
  }
  return out;
}

/**
 * The example-intro phrases that mark the NEXT backtick as an example.
 *
 * Only the CLOSE forms count (`e.g.`, `for example`, `such as`, `ví dụ`) —
 * a loose word like `example` would swallow the REAL evidence of the next
 * sentence (the fail-safe rule of this repo: a finding is NEVER downgraded).
 */
const EXAMPLE_INTRO_NEAR_RE = /(?:e\.g\.|for\s+example|such\s+as|ví\s+dụ)\s*,?\s*$/i;

/** How far back the example-intro phrase may sit from the backtick. */
const EXAMPLE_LOOKBACK = 20;

/** True when the backticked span is an ILLUSTRATIVE example (not evidence). */
function isExampleSpan(text: string, at: number): boolean {
  const window = text.slice(Math.max(0, at - EXAMPLE_LOOKBACK), at);
  return EXAMPLE_INTRO_NEAR_RE.test(window);
}

/** Every evidence anchor the text quotes. */
export function anchorsOf(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(BACKTICK_RE)) {
    const raw = m[1]!.trim();
    if (isPathSpan(raw)) continue;
    // SA4E-445 live `9b9af7b5` (P0): an inline backtick that only illustrates
    // (`(e.g. \`#a + #b + #a\`)`) is NOT evidence — it exists nowhere in the
    // file ⇒ the check called the REAL finding fabricated.
    if (isExampleSpan(text, m.index ?? 0)) continue;
    for (const part of anchorParts(raw)) {
      const anchor = normalizeAnchor(part);
      if (anchor.length >= MIN_ANCHOR) out.add(anchor);
    }
  }
  for (const anchor of fencedAnchors(text)) out.add(anchor);
  return [...out];
}
