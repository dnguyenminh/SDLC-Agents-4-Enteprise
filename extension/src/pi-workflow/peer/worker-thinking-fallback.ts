/**
 * SA4E-445 W1/Y3 — keep the last substantive thinking block as a fallback report.
 *
 * A small model can burn the whole output budget on thinking and then emit only
 * intent chatter ("Let me read…"); the loop keeps the last real analysis and uses
 * it when the report is intent-only (UAT 2026-11-28: 12,389 chars).
 *
 * Y3: `onThinking` receives STREAMING TOKEN DELTAS (1–15 chars) — the old
 * per-delta check NEVER fired; the accumulator CONCATENATES and checks the buffer.
 *
 * SA4E-445 PHẦN 16 (`II2` L1) — THE SALVAGE KEEPS THE TAIL. A worker's
 * conclusion lives at the END of its thinking (UAT 2026-12-01: the block ended
 * mid-sentence after "Confirmed vacuous (from what I read):"), so the head cut
 * threw away the verdict. The cut is now announced, too.
 */
import { isIntentOnly } from './worker-intent-filter.js';
import { isRawThinkingText } from './worker-verified-report.js';
import { withWorkerThinkingCap } from './worker-thinking-cap.js';
import { proportionalThinkingCapChars, usableFromNCtx } from '../../pi-agent/proportional-budget.js';

/** Minimum length of a thinking block worth remembering. */
export const MIN_THINKING_CHARS = 200;

/**
 * JJ12 AC#3 — the thinking budget of ONE small-tier exploration turn (chars).
 * Live evidence (`23958c15` L10): 17,228 chars / 3m58s, then `stop = length`,
 * `textLen = 0`. SA4E-454 dot 8.4: at 16K this IS the proportional cap.
 */
export const WORKER_EXPLORE_MAX_THINKING_CHARS = 8000;

/**
 * JJ12 AC#3 — the thinking sink of ONE exploration turn: the turn STOPS at the
 * cap; the accumulator keeps the captured thinking. SA4E-454 dot 8.4: the cap
 * is PROPORTIONAL (no `16384` cliff), reserving 40–45% of the output budget.
 */
export function exploreThinkingSink(
  abort: () => void, onThinking?: (t: string) => void, nCtx?: number, maxOutputTokens?: number, isVerifier?: boolean,
): ((t: string) => void) | undefined {
  if (!onThinking || typeof nCtx !== 'number' || nCtx <= 0) return undefined;
  const cap = proportionalThinkingCapChars(usableFromNCtx(nCtx), maxOutputTokens, isVerifier === true);
  return withWorkerThinkingCap({ cap, abort, onThinking }).onThinking;
}

/** Hard cap on the remembered buffer (a session must not grow it without bound). */
const MAX_THINKING_BUFFER = 50000;

/** Accumulates streaming thinking deltas into `state.lastThinking` (per turn). */
export interface ThinkingAccumulator {
  onThinking: (delta: string) => void;
  resetTurn: () => void;
}

/**
 * Y3: wrap `onThinking` so streaming token deltas accumulate into the latest
 * turn's thinking block. Works even when `onThinking` is undefined (the caller
 * may only need the captured `state.lastThinking`).
 */
export function createThinkingAccumulator(
  state: { lastThinking?: string },
  onThinking?: (text: string) => void,
): ThinkingAccumulator {
  let buf = '';
  return {
    resetTurn: () => { buf = ''; },
    onThinking: (delta: string) => {
      if (delta) {
        buf += delta;
        if (buf.length > MAX_THINKING_BUFFER) buf = buf.slice(buf.length - MAX_THINKING_BUFFER);
        // SA4E-445 JJ12: a truncated/aborted turn (shorter thinking) must NOT
        // overwrite a longer, substantive analysis already stored in
        // state.lastThinking (a 2,400-char abort never replaces a 10,000-char
        // full analysis).
        if (buf.trim().length >= MIN_THINKING_CHARS &&
          (!state.lastThinking || buf.length > state.lastThinking.length)) {
          state.lastThinking = buf;
        }
      }
      onThinking?.(delta);
    },
  };
}

/** Wrap `onThinking` so the last substantive block is stored on `state` (compat). */
export function captureThinking(
  state: { lastThinking?: string },
  onThinking?: (text: string) => void,
): (text: string) => void {
  return createThinkingAccumulator(state, onThinking).onThinking;
}

/** The header of a sanitized thinking fallback (the reader MUST know it is raw). */
export const UNSTRUCTURED_THINKING_HEADER =
  '[UNSTRUCTURED THINKING FALLBACK — worker hit output cap before writing final report; NOT verified]';

/**
 * The hard cap of the sanitized thinking fallback (chars).
 *
 * SA4E-445 PHẦN 16 (`II2` L1): the cap was 2.500 while the remembered buffer
 * holds up to 50.000 chars — 95% of the salvaged analysis was thrown away.
 * The reply travels through `PEER_MESSAGE_MAX_CHARS = 16_000`, so 12.000 is
 * the widest cap that still fits (≈3K tokens on a 16K coordinator context).
 */
export const MAX_THINKING_FALLBACK_CHARS = 12000;

/**
 * SA4E-445 PHẦN 16 (`II2` L1) — the notice that records the cut.
 *
 * A silent truncation is a lie: the reader cannot tell a complete monologue
 * from a truncated one. The notice states HOW MUCH was dropped, so the
 * coordinator never treats a salvaged fragment as a finished analysis.
 */
export function thinkingCutNotice(dropped: number, kept: number): string {
  return `[cut: kept the last ${kept} of ${kept + dropped} chars — ${dropped} earlier chars dropped; the conclusion is at the END]`;
}

/**
 * SA4E-445 BB7 — the REPETITION COLLAPSE patterns.
 *
 * LIVE EVIDENCE (session `75098fd8`): the collapse also happens WITHOUT a
 * space — `NearlyNearlyNearlyNearlyNearly` (findings `8e61aec7`) and
 * `ActuallyActuallyActuallyActuallyActually` (`f48752a1`) passed the old
 * word regex (it required `\s+` between the repeats).
 *
 * The patterns are NOT global: `exec` with `/g` keeps its `lastIndex` and the
 * second call would start in the middle of the string.
 */
/** A word (or short phrase) repeated >= 4 times in a row — the repetition collapse. */
const REPEATED_WORD_RE = /\b([\w$.-]{2,})\b(?:\s+\1){3,}/i;

/** A word repeated >= 4 times WITHOUT a space (`NearlyNearlyNearlyNearly`). */
const REPEATED_GLUED_WORD_RE = /([A-Za-z]{3,})\1{3,}/;

/**
 * A punctuation run repeated >= 6 times in a row (`::::::`, `,,,`).
 *
 * SA4E-445 PHẦN 11 (EE8) — THE MARKDOWN RULE IS NOT A COLLAPSE:
 *   the old class was `[:;.,\-_=]`, so a markdown rule (`------`,
 *   `======`) or the compaction banner (`----------------------Compaction…`)
 *   cut the WHOLE analysis that followed it. A rule is legitimate content —
 *   only the punctuation that cannot be meaningful is a collapse.
 */
const REPEATED_CHAR_RE = /([:;.,])\1{5,}/;

/**
 * Cut the repetition collapses out of a thinking block.
 *
 * Everything FROM the first collapse onwards is dropped: the tail of a
 * collapsed monologue is always noise.
 *
 * REFINEMENT (SA4E-445 BB7 vs the Y3 "never lost" contract): a collapse that
 * starts at the VERY FIRST character has no salvageable prefix — the whole
 * block IS the collapse. The text is then KEPT (the header still marks it as
 * an UNVERIFIED fallback): the Y3 contract ("the thinking itself is kept —
 * never lost") wins over the BB7 tail-cut, and the block can never be
 * mistaken for a verified report.
 */
function stripRepetition(raw: string): string {
  let cutAt = raw.length;
  for (const re of [REPEATED_WORD_RE, REPEATED_GLUED_WORD_RE, REPEATED_CHAR_RE]) {
    const m = re.exec(raw);
    if (!m || m.index === 0) continue;
    if (m.index < cutAt) cutAt = m.index;
  }
  return raw.slice(0, cutAt).trimEnd();
}

/**
 * SA4E-445 AA1 — sanitize the raw thinking block before it can become a report.
 *
 * The block is cut to `maxChars`, the repetition collapses are removed and the
 * UNVERIFIED header is attached: the reader must never mistake the internal
 * monologue of a truncated worker for a verified finding list.
 *
 * SA4E-445 PHẦN 16 (`II2` L1) — THE TAIL IS KEPT, NOT THE HEAD.
 *
 * LIVE EVIDENCE (UAT 2026-12-01, worker `qa-agent → e2e/src/screenplay/tasks`):
 * the salvaged block ended mid-sentence — "Confirmed vacuous (from what I
 * read):\n-" — because the cut took the FIRST chars. A worker's conclusion
 * lives at the END of its thinking ("I checked X, Y, Z ⇒ confirmed …"), so
 * cutting the head throws away exactly the part that carries the verdict.
 *
 * The cut is now announced (`thinkingCutNotice`) — a truncated fallback must
 * never look like a complete one.
 */
export function sanitizeThinkingFallback(raw: string, maxChars = MAX_THINKING_FALLBACK_CHARS): string {
  const body = stripRepetition((raw ?? '').trim());
  if (body.length <= maxChars) return `${UNSTRUCTURED_THINKING_HEADER}\n${body}`.trim();
  const kept = body.slice(-maxChars);
  const notice = thinkingCutNotice(body.length - kept.length, kept.length);
  return `${UNSTRUCTURED_THINKING_HEADER}\n${notice}\n${kept}`.trim();
}

/** Replace an intent-only OR empty OR raw-monologue report with the captured analysis. */
export function applyThinkingFallback<T extends { text: string }>(result: T, lastThinking?: string): T {
  if (!lastThinking) return result;
  const text = result.text ?? '';
  const isReport = text.trim().length > 0 && !isIntentOnly(text) && !isRawThinkingText(text, lastThinking);
  if (isReport) return result;
  return { ...result, text: sanitizeThinkingFallback(lastThinking) };
}