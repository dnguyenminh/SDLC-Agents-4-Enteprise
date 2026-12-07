/**
 * Pure pattern detection helpers for RepetitiveToolCallGuard:
 * canonicalization, argument serialization, search pattern extraction,
 * empty search result checks, and ping-pong cycle detection.
 */
import { extractToolResultText } from '../pi-event-mapper.js';
import type { SessionTurnHooks } from './turn-guards.js';

export const SEARCH_TOOLS = new Set(['find', 'grep', 'ls']);
/** Tools whose successful execution proves forward progress and resets the empty-search streak. */
export const PROGRESS_SEARCH_OR_READ_TOOLS = new Set([
  'find', 'grep', 'ls', 'read', 'read_code_block', 'read_method', 'code_search', 'get_curated_context', 'mem_search',
]);
const EMPTY_PATTERNS = /^(?:\(?\s*)?(?:no files found|no matches found|0 matches|empty directory|directory is empty|no matching|nothing found)\b/i;
const GREP_HIT_LINE_RE = /^[^\r\n]+:\d+:/m;
const MAX_EMPTY_NOTICE_CHARS = 160;
const NOT_FOUND_PATTERNS = /ENOENT|no such file|not found|does not exist/i;
const MARKER_NOT_EXECUTED = 'was not executed';
const MARKER_OUTPUT_LIMIT = 'hit the output token limit';

export interface EmptySearchRecord {
  toolName: string;
  scope: string;
  pattern: string;
}

export function isTruncationError(result: unknown): boolean {
  const text = extractToolResultText(result) ?? '';
  return text.includes(MARKER_NOT_EXECUTED) && text.includes(MARKER_OUTPUT_LIMIT);
}

/**
 * SA4E-445 S4 — a DENIED sandbox/tool result. These results often arrive
 * WITHOUT `isError`, so the guard used to treat them as successes and reset
 * its failure counters (the model could retry 40+ denied calls undetected).
 */
const DENIED_PATTERNS =
  /\b(?:EXECUTABLE_NOT_ALLOWED|SYMLINK_ESCAPE_FORBIDDEN|DANGEROUS_ARG_FORBIDDEN|ABSOLUTE_PATH_FORBIDDEN|PATH_OUTSIDE_WORKSPACE|NOT_ALLOWED|FORBIDDEN)\b|permission denied|not permitted|\bEACCES\b|\bEPERM\b|blocked by policy/i;

const EXPLICIT_DENIAL_PREFIX_RE =
  /^(?:Tool call denied|Dynamic tool chaining (?:is disabled|denied)|Sandbox execution denied|Error invoking |Permission denied|EACCES:|EPERM:|SNAPSHOT_MISMATCH:)/i;

const MAX_DENIED_NOTICE_CHARS = 320;

export function isDeniedToolResult(result: unknown): boolean {
  const text = extractToolResultText(result);
  if (text === undefined) return false;
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.startsWith('{"status":"ok"')) return false;
  if (EXPLICIT_DENIAL_PREFIX_RE.test(trimmed)) return true;
  if (trimmed.length > MAX_DENIED_NOTICE_CHARS || trimmed.includes('\n')) return false;
  return DENIED_PATTERNS.test(trimmed);
}

/**
 * SA4E-445 item 5 fix — a tool result that is a FAILURE even when the event
 * carries no `isError` flag. The MCP bridge wraps tool errors as content text
 * (`Error invoking X: ...`, `Sandbox execution denied ...`, `Path not found`),
 * so `isError` is falsy and the harvester used to store these as findings —
 * polluting the evidence store with tooling errors (e.g. `LINE_RANGE_EXCEEDED`
 * mislabelled `COMPILER_ERROR`).
 */
const TOOL_FAILURE_PATTERNS: RegExp[] = [
  /^Error invoking /i,
  /^Sandbox execution denied/i,
  /^Path not found/i,
  /\bTool failed:/i,
  /\bLINE_RANGE_EXCEEDED\b/,
  /\bPATH_OUTSIDE_WORKSPACE\b/,
  /\bSYMLINK_ESCAPE_FORBIDDEN\b/,
  /\bEXECUTABLE_NOT_ALLOWED\b/,
  /\bDANGEROUS_ARG_FORBIDDEN\b/,
  /\bABSOLUTE_PATH_FORBIDDEN\b/,
  /\bMODULE_NOT_FOUND\b/,
  /\bnot allowlisted\b/,
  /\bEACCES\b|\bEPERM\b/,
];

export function isToolFailureResult(result: unknown): boolean {
  const text = extractToolResultText(result);
  if (!text) return false;
  const trimmed = text.trim();
  if (trimmed.startsWith('{"status":"ok"')) return false;
  if (trimmed.startsWith('{"status":"error"')) return true;
  if (trimmed.length > 600 && trimmed.includes('\n') && !/^Error invoking |^Sandbox execution denied|^Path not found/i.test(trimmed)) {
    return false;
  }
  return TOOL_FAILURE_PATTERNS.some((re) => re.test(trimmed));
}

/**
 * Tools excluded from the per-tool failure-loop counter: pure exploration
 * reads legitimately miss (different paths) and are covered by the empty-search
 * and failure-class detectors instead.
 *
 * SA4E-445 A5: `read_code_block` is NOT exempt any more — it returns
 * FILE_NOT_FOUND as a normal result (isError=false), so the doom loop of
 * guessing the same missing file was invisible to the circuit breaker.
 */
export const FAILURE_LOOP_EXEMPT_TOOLS = new Set([
  'read', 'read_method', 'ls', 'find', 'grep', 'peer_list', 'peer_status', 'submit_finding',
]);

function canonicalize(obj: unknown): unknown {
  if (obj == null || typeof obj !== 'object') {
    return typeof obj === 'string' ? obj.replace(/\\/g, '/') : obj;
  }
  if (Array.isArray(obj)) return obj.map(canonicalize);
  const keys = Object.keys(obj as Record<string, unknown>).sort();
  const res: Record<string, unknown> = {};
  for (const k of keys) res[k] = canonicalize((obj as Record<string, unknown>)[k]);
  return res;
}

export function serializeArgs(args: unknown): string {
  if (args == null) return '';
  if (typeof args !== 'object') return String(args);
  try { return JSON.stringify(canonicalize(args)); } catch { return String(args); }
}

export function extractSearchScope(args: unknown): string {
  if (!args || typeof args !== 'object') return '';
  const a = args as Record<string, unknown>;
  const raw = a.path ?? a.folder ?? a.dir ?? a.cwd ?? '';
  return typeof raw === 'string' ? raw.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() : '';
}

export function extractSearchPattern(args: unknown): string {
  if (!args || typeof args !== 'object') return '';
  const a = args as Record<string, unknown>;
  const raw = a.pattern ?? a.query ?? a.regex ?? '';
  return typeof raw === 'string' ? raw.toLowerCase().trim() : '';
}

export function isEmptySearchResult(toolName: string, isError: boolean, result: unknown): boolean {
  if (!SEARCH_TOOLS.has(toolName)) return false;
  const text = extractToolResultText(result);
  if (isError) return text ? (NOT_FOUND_PATTERNS.test(text) || EMPTY_PATTERNS.test(text.trim())) : true;
  if (text === undefined) return true;
  const trimmed = text.trim();
  if (trimmed.length === 0) return true;
  if (trimmed.length > MAX_EMPTY_NOTICE_CHARS || trimmed.includes('\n') || GREP_HIT_LINE_RE.test(trimmed)) {
    return false;
  }
  return EMPTY_PATTERNS.test(trimmed);
}

export function areSearchesSimilar(a: EmptySearchRecord, b: EmptySearchRecord): boolean {
  if (a.scope && b.scope && (a.scope === b.scope || a.scope.startsWith(b.scope) || b.scope.startsWith(a.scope))) return true;
  if (a.pattern && b.pattern && a.pattern === b.pattern) return true;
  return !a.scope && !b.scope;
}

export function detectPingPongCycle(history: readonly string[], maxPeriod = 4): boolean {
  const len = history.length;
  for (let p = 2; p <= maxPeriod; p++) {
    if (len < 2 * p) continue;
    let match = true;
    for (let i = 0; i < p; i++) {
      if (history[len - 2 * p + i] !== history[len - p + i]) { match = false; break; }
    }
    if (match && history.slice(len - p, len).some((k) => k !== history[len - p])) return true;
  }
  return false;
}

export function notifyRepetitiveTrip(hooks: SessionTurnHooks, toolName: string, customMessage?: string): void {
  const id = `circuit-breaker-${Date.now()}`;
  const message = customMessage ??
    `Turn aborted by Circuit Breaker: Model repeated failing tool call '${toolName}' with identical arguments. Aborting turn to prevent doom loop.`;
  try {
    hooks.onToolEvent?.({ phase: 'start', id, name: 'circuit-breaker', args: { toolName } });
    hooks.onToolEvent?.({ phase: 'end', id, name: 'circuit-breaker', isError: true, result: message });
  } catch { /* notification must never break the guard */ }
}
