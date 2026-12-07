/**
 * Multi-turn worker intent-chatter detection and stripping.
 *
 * During a multi-tool turn, small-context models emit a 1-sentence narration
 * ("I'll start by...", "Let me read...") before every tool call. `turn-pump`
 * joins those narrations with `\n\n`, producing 3,000-7,000 chars of chatter.
 *
 * SA4E-445 fix #1 (UAT 2026-11-26, tab 852623b9): the English word list alone
 * missed a worker that narrated in Vietnamese — 26 paragraphs of pure chatter
 * were published as a report because `isIntentOnly` was false. The detector
 * now ALSO uses a language-agnostic SHAPE check (`isNarrativeOnly`): a reply
 * with no citation, no report heading, no verdict tag and no "nothing found"
 * conclusion is narration, whatever language it is written in.
 *
 * This module:
 *  1. Detects when an entire reply (of any length) consists only of tool-call
 *     intent narration + optional circuit-breaker banners (`isIntentOnly`),
 *     so `runWorkerWorkLoop` triggers the Temp-KB synthesis turn.
 *  2. Strips leading intent-chatter paragraphs when substantive findings follow
 *     (`stripLeadingIntentChatter`), so KB ingestion and Round-2 verifiers
 *     receive clean findings instead of 4,500 chars of "Let me..." noise.
 */
import { isNarrativeOnly } from './worker-report-shape.js';

const INTENT_WORDS_RE =
  /\b(i'?ll|i will|i'?m going to|let me|now the|let's check|start(ing)? by|first,?\s*i)\b/i;

const CIRCUIT_BANNER_LINE_RE =
  /^(?:⚠️\s*(?:[A-Z0-9_]+:|Turn aborted)|\[System:\s*Turn aborted by Circuit Breaker|\[THINKING DIGEST\s*→\s*TempKB#)/i;

/**
 * SA4E-445 BB2 — the CONTROL banners of the host (never a worker report).
 *
 * `⚠️ TOKEN_HEADROOM_REACHED …` / `⚠️ TOOL_BUDGET_REACHED …` / `Turn aborted`.
 */
const TRIP_BANNER_RE =
  /^(?:⚠️\s*(?:TOKEN_HEADROOM_REACHED|TOOL_BUDGET_REACHED|CIRCUIT_BREAKER|CONTEXT_CHECKPOINT)\b|⚠️\s*Turn aborted\b|Turn aborted\b)/i;

const STRUCTURED_FINDING_RE =
  /(?:[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+:\d+\s*(?:—|--|-|:)|\[(?:CONFIRMED|REFUTED|CORRECTED|TEMP-KB CROSS-VALIDATION)\])/i;

const MULTILINE_REPORT_RE = /\n\s*(?:[-*•]|\d+[.)]|#{1,6}\s)/;

/** Max length of a single tool-call narration paragraph. */
const MAX_CHATTER_PARA_CHARS = 420;

/** Remove circuit-breaker banner lines from a paragraph. */
function stripBannerLines(para: string): string {
  return para
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !CIRCUIT_BANNER_LINE_RE.test(l))
    .join('\n')
    .trim();
}

/** True when a single paragraph is purely tool-call narration or a trip banner. */
export function isIntentChatterParagraph(para: string): boolean {
  // SA4E-445 BB6: the UNSTRUCTURED THINKING FALLBACK header and the
  // `FINDINGS: <n>` protocol line are REPORT MARKERS — they must never be
  // stripped (the header was deleted in session `75098fd8`, so the coordinator
  // read a raw monologue as a verified finding).
  if (/^\s*\[UNSTRUCTURED THINKING FALLBACK/i.test(para) || /\bFINDINGS:\s*\d+\b/i.test(para)) {
    return false;
  }
  const clean = stripBannerLines(para);
  if (clean.length === 0) return true;
  if (clean.length > MAX_CHATTER_PARA_CHARS) return false;
  if (STRUCTURED_FINDING_RE.test(clean) || MULTILINE_REPORT_RE.test(clean)) return false;
  return INTENT_WORDS_RE.test(clean);
}

/**
 * SA4E-445 BB2 — true when the text is ONLY a trip banner.
 *
 * The banner (`⚠️ TOKEN_HEADROOM_REACHED …`) is a CONTROL message, never a
 * report: it must not overwrite the worker's real report.
 */
export function isTripBannerOnly(text: string | undefined): boolean {
  const t = (text ?? '').trim();
  if (t.length === 0) return false;
  const lines = t.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length === 0) return false;
  return lines.every((l) => TRIP_BANNER_RE.test(l));
}

/**
 * True when `text` contains only intent narration (1 or N paragraphs, plus any
 * trailing circuit-breaker banner) and zero substantive findings.
 *
 * Two detectors, OR-ed:
 *  1. the English word list (original behaviour), and
 *  2. the language-agnostic SHAPE check (`isNarrativeOnly`) — no citation, no
 *     report heading, no verdict tag, no "nothing found" conclusion.
 */
export function isIntentOnly(text: string | undefined): boolean {
  const t = (text ?? '').trim();
  if (t.length === 0) return false;
  if (isNarrativeOnly(t)) return true;
  const paras = t.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
  if (paras.length === 0) return false;
  const hasIntentWord = paras.some((p) => INTENT_WORDS_RE.test(stripBannerLines(p)));
  return hasIntentWord && paras.every((p) => isIntentChatterParagraph(p));
}

/**
 * Strips leading intent-chatter paragraphs when substantive report paragraphs
 * follow. Fail-open: returns the trimmed input unchanged if all paragraphs are
 * chatter so a reply is never blanked out.
 */
export function stripLeadingIntentChatter(text: string | undefined): string {
  const t = (text ?? '').trim();
  if (t.length === 0) return '';
  const paras = t.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
  let firstSubstantive = 0;
  while (firstSubstantive < paras.length && isIntentChatterParagraph(paras[firstSubstantive]!)) {
    firstSubstantive++;
  }
  if (firstSubstantive === 0 || firstSubstantive >= paras.length) return t;
  return paras.slice(firstSubstantive).join('\n\n').trim();
}

/**
 * If a worker mistakenly sent its concrete findings report via `peer_send` and
 * then returned only a short status/chatter reply in `text`, recover the
 * findings payload from the `peer_send` tool call arguments.
 */
export function recoverPeerSendReport(
  text: string | undefined,
  toolCalls: ReadonlyArray<unknown> | undefined,
): string {
  const cur = (text ?? '').trim();
  if (STRUCTURED_FINDING_RE.test(cur)) return cur;
  for (let i = (toolCalls?.length ?? 0) - 1; i >= 0; i--) {
    const tc = toolCalls![i] as { name?: unknown; arguments?: Record<string, unknown> } | undefined;
    if (tc?.name !== 'peer_send') continue;
    const msg = typeof tc.arguments?.message === 'string' ? tc.arguments.message.trim() : '';
    if (msg.length >= 80 && STRUCTURED_FINDING_RE.test(msg)) {
      return cur.length > 0 ? `${msg}\n\n${cur}` : msg;
    }
  }
  return cur;
}
