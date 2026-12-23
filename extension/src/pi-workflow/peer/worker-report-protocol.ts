/**
 * SA4E-445 fix #6 — the worker REPORT PROTOCOL (a machine-readable count).
 *
 * WHY THIS EXISTS
 * The system had to guess whether a worker had found anything by matching
 * NATURAL LANGUAGE ("no findings", "không phát hiện lỗ hổng"). A regex on
 * prose is language-bound: it silently fails on the next language and it
 * hardcodes vocabulary into the codebase. The KB already stores the worker
 * report as a multilingual embedding, but an embedding cannot answer "does
 * this reply CONCLUDE that nothing was found?" — that is a property of the
 * whole sentence, not a similarity between two texts.
 *
 * THE CONTRACT
 * Every final worker report ends with ONE machine-readable line:
 *
 *   FINDINGS: <n>
 *
 * where <n> is the number of concrete findings (0 = "nothing found"). The
 * count is language-independent BY CONSTRUCTION — no vocabulary, no regex per
 * language.
 *
 * SA4E-445 FIX #1 — TASK TYPE SUPPORT
 * Not all tasks are audit/review. For MEASUREMENT/COUNTING tasks (LOC, file
 * counts, metric collection), the worker MUST return actual data/JSON results
 * instead of being forced into the FINDINGS sentinel. The protocol now
 * supports an optional taskType parameter:
 *   - "audit" (default): requires FINDINGS sentinel, FINDINGS: 0 means nothing found
 *   - "measurement": worker returns actual data/JSON, sentinel is OPTIONAL
 *   - "synthesis": worker returns summary, sentinel is OPTIONAL
 *
 * The report AROUND the sentinel is also fixed: the INTERNAL layer is ENGLISH
 * (see WORKER_INTERNAL_LANGUAGE below). The worker report is a protocol
 * artifact; the coordinator localises it for the user in the PRESENTATION
 * layer (see pi-agent/language-policy.ts).
 *
 * THE SENTINEL IS A CONTRACT, NOT A TRUST BOUNDARY
 * When it is missing (an older worker, a truncated reply, a non-compliant
 * model) every detector falls back to the structural heuristics, so nothing
 * regresses. When it IS present it wins over the heuristics: the worker said
 * "I found 0" — no amount of prose parsing may overrule that.
 */

export type WorkerTaskType = 'audit' | 'measurement' | 'synthesis';

/**
 * The sentinel VALUE line, after markdown decoration has been stripped.
 *
 * The line must START with the label, so a prose sentence ("the findings: we
 * found 3 bugs in auth") never matches — the sentinel is a contract, not a
 * phrase. Optional bold/code decoration around the label and the value is
 * tolerated because models add it.
 */
const SENTINEL_RE = /^\*{0,2}FINDINGS(?:\s+COUNT)?\*{0,2}\s*[:：]\s*\*{0,2}\s*(.+?)\s*\*{0,2}$/i;

/**
 * Values that mean "no findings".
 *
 * A BOUNDED ENUM, not natural-language matching: the protocol asks for a
 * number, this only rescues a malformed sentinel. "none"/"no"/"zero" are
 * English; "không"/"khong" cover the Vietnamese worker that triggered the
 * original bug.
 */
const ZERO_VALUES = ['0', 'none', 'no', 'zero', 'nothing', 'nil', 'không', 'khong'];

/**
 * The instruction appended to every worker report prompt.
 *
 * The model is told the line must be LAST — the parser reads the FIRST
 * matching line, so a stray "FINDINGS:" in the middle is harmless.
 */
export function buildWorkerReportProtocol(taskType: WorkerTaskType = 'audit'): string {
  if (taskType === 'audit') {
    return 'END the report with ONE final line, exactly: "FINDINGS: <number>" — <number> is how many concrete findings you listed (0 if you found none).';
  }
  if (taskType === 'measurement') {
    return 'RETURN the measured data/JSON as your final output. The "FINDINGS: <number>" sentinel is OPTIONAL for measurement tasks — include it only if you also performed an audit within the same task.';
  }
  if (taskType === 'synthesis') {
    return 'RETURN the synthesis/summary as your final output. The "FINDINGS: <number>" sentinel is OPTIONAL for synthesis tasks — include it only if you also performed an audit within the same task.';
  }
  return 'END the report with ONE final line, exactly: "FINDINGS: <number>" — <number> is how many concrete findings you listed (0 if you found none).';
}

/**
 * The INTERNAL-layer language directive.
 *
 * SA4E-445 fix #6: the worker report is a PROTOCOL artifact. Its language is
 * fixed by contract (English), so the coordinator can parse it reliably and
 * localise it for the user in the PRESENTATION layer. A worker that reports
 * in its own language breaks every deterministic check downstream.
 */
export const WORKER_INTERNAL_LANGUAGE =
  'Write the report in ENGLISH — it is an internal protocol artifact; the coordinator localises it for the user. ';

/** The protocol signal of a worker reply. */
export type FindingsSignal =
  /** No usable sentinel — fall back to the structural heuristics. */
  | 'none'
  /** The worker explicitly reported ZERO findings. */
  | 'zero'
  /** The worker explicitly reported at least one finding. */
  | 'some';

/** Strip markdown decoration from a candidate sentinel line. */
function normalizeLine(line: string): string {
  let s = line.trim();
  s = s.replace(/^(?:[-*+>][ \t]*)+/, '');
  s = s.replace(/^#+[ \t]*/, '');
  return s.trim();
}

/** The count of a sentinel value (null = not a usable count). */
function parseCount(raw: string): number | null {
  const v = raw.trim();
  const digits = /^(\d+)/.exec(v);
  if (digits) return Number(digits[1]);
  const word = v.toLowerCase().split(/[\s,.]/)[0] ?? '';
  if (ZERO_VALUES.includes(word)) return 0;
  return null;
}

/**
 * The count of the LAST usable sentinel in a worker reply.
 *
 * SA4E-445 PHẦN 16 (`II3`): the coordinator's per-scope table must be built
 * from the machine-readable facts, never from a re-reading of the prose. The
 * DECLARED count ("the worker said it found N findings") is one of them —
 * language-independent by construction, exactly like the signal below.
 *
 * @param text - The worker reply (raw, or as stored in the KB)
 * @returns The declared count, or null when the reply carries no sentinel
 */
export function declaredFindingsCount(text: string): number | null {
  let count: number | null = null;
  for (const line of (text ?? '').split('\n')) {
    const m = SENTINEL_RE.exec(normalizeLine(line));
    if (!m) continue;
    const n = parseCount(m[1] ?? '');
    if (n === null) continue;
    count = n;
  }
  return count;
}

/**
 * The protocol signal of a worker reply.
 *
 * @param text - The worker reply (raw, or as stored in the KB)
 * @param taskType - The task type to interpret the signal for
 */
export function findingsSignal(text: string, taskType: WorkerTaskType = 'audit'): FindingsSignal {
  // SA4E-445: for measurement/synthesis tasks, the sentinel is optional
  if (taskType !== 'audit') {
    const count = declaredFindingsCount(text);
    if (count === null) return 'none';
    return count > 0 ? 'some' : 'zero';
  }
  // SA4E-445: the AUTHORITATIVE sentinel is the LAST standalone one (the
  // protocol puts it at the end). A stray earlier line must not override it.
  const count = declaredFindingsCount(text);
  if (count === null) return 'none';
  return count > 0 ? 'some' : 'zero';
}

/** True when the reply carries a usable sentinel. */
export function hasFindingsSentinel(text: string): boolean {
  return findingsSignal(text) !== 'none';
}

/**
 * Check if the worker reply contains actual measurement data (JSON/structured output)
 * instead of just the FINDINGS sentinel. Used for measurement tasks.
 */
export function hasMeasurementData(text: string): boolean {
  const trimmed = text.trim();
  // Check for JSON-like content
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return true;
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return true;
  // Check for table-like content (markdown tables)
  if (trimmed.includes('|') && trimmed.includes('---')) return true;
  // Check for key-value pairs with metrics
  if (/^\w+:\s*\d+/m.test(trimmed)) return true;
  return false;
}