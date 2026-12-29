/**
 * SA4E-488 — Real runtime `Goal → Act → Check → Adjust → Stop` loop extension.
 *
 * Watches turn start (`before_agent_start` / `agent_start`) and completed tool
 * calls (`tool_result` where `isError !== true`) to record passing checks and
 * distinct evidence sources (`file:<path>`, `id:<entry_id>`, `cmd:<exe>`).
 * Completed non-error retrieval calls satisfy their check even on zero hits
 * (preventing Adjust amplification loops with CRAG on out-of-scope questions),
 * while `sources` strictly counts real non-empty evidence.
 */
import type { ExtensionAPI, InlineExtension } from '@earendil-works/pi-coding-agent';
import { evaluateLoopCompletion } from '../../pi-agent/declarative-agent-spec.js';
import { appendEpisodicEvent, countEpisodicEvents } from './episodic-memory-store.js';

export const DECLARATIVE_LOOP_EXTENSION_NAME = 'sa4e-declarative-loop-check';
export const DECLARATIVE_LOOP_ADJUST_TYPE = 'sdlc-loop-adjust';
export const DEFAULT_MAX_LOOP_ADJUST_RETRIES = 2;

const RETRIEVAL_TOOLS: ReadonlySet<string> = new Set([
  'mem_search', 'code_search', 'get_curated_context', 'mem_generate', 'grep', 'find',
]);
const EVIDENCE_ARRAY_KEYS = ['results', 'matches', 'entries', 'items', 'hits', 'sources'] as const;
const EMPTY_RESULT_RE = /^(?:no results?(?: found)?\.?|0 results?\.?|\[\s*\]|\{\s*\}|no matches(?: found)?\.?)$/i;
const INSUFFICIENT_DATA_RE = /không đủ dữ liệu|insufficient (?:evidence|data|context)/i;
const PATH_IN_TEXT_RE = /(?:"(?:path|file|file_path|source_file)"\s*:\s*"([^"]+)")/gi;
const ENTRY_ID_RE = /(?:"entry_id"\s*:\s*"?([A-Za-z0-9_.-]{2,40})"?)/gi;

export interface LoopTelemetryEvent {
  readonly retry: number;
  readonly maxRetries: number;
  readonly elapsedMs: number;
  readonly sources: number;
  readonly episodicEvents: number;
  readonly missing: readonly string[];
  readonly done: boolean;
}

export interface DeclarativeLoopOptions {
  readonly requiredChecks: readonly string[];
  readonly maxAdjustRetries?: number;
  readonly workspaceRoot?: string;
  readonly sessionId?: string;
  readonly onLoopTelemetry?: (event: LoopTelemetryEvent) => void;
  readonly onWorkingStatus?: (working: boolean, label: string) => void;
}

function resultTextOf(content: ReadonlyArray<{ type?: string; text?: string }> | undefined): string {
  return (content ?? [])
    .filter((c): c is { type: 'text'; text: string } => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('\n');
}

/** Detect empty or insufficient retrieval outputs so they do not inflate evidence `sources`. */
export function isEmptyEvidenceResult(normTool: string, text: string): boolean {
  if (!RETRIEVAL_TOOLS.has(normTool)) return false;
  const trimmed = text.trim();
  if (!trimmed || EMPTY_RESULT_RE.test(trimmed) || INSUFFICIENT_DATA_RE.test(trimmed)) return true;
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const presentArrays = EVIDENCE_ARRAY_KEYS.filter((k) => Array.isArray(obj[k]));
      if (presentArrays.length > 0) {
        return presentArrays.every((k) => (obj[k] as unknown[]).length === 0);
      }
      if (typeof obj.total === 'number' && obj.total === 0) return true;
    } catch { /* non-JSON text falls through */ }
  }
  return false;
}

function addEvidenceSources(
  sources: Set<string>,
  normTool: string,
  input: Record<string, unknown> | undefined,
  text: string,
): void {
  const pathArg = input?.path ?? input?.file_path ?? input?.filePath;
  if (typeof pathArg === 'string' && pathArg.trim()) {
    sources.add(`file:${pathArg.trim().replace(/\\/g, '/')}`);
    return;
  }
  let found = false;
  for (const m of text.matchAll(PATH_IN_TEXT_RE)) {
    if (m[1]) {
      sources.add(`file:${m[1].trim().replace(/\\/g, '/')}`);
      found = true;
    }
  }
  for (const m of text.matchAll(ENTRY_ID_RE)) {
    if (m[1]) {
      sources.add(`id:${m[1].trim()}`);
      found = true;
    }
  }
  if (!found && text.trim()) sources.add(`tool:${normTool}`);
}

/** Extract canonical passed-check tokens and distinct non-empty evidence sources. */
export function recordPassedCheckTokens(
  passed: Set<string>,
  toolName: string,
  input: Record<string, unknown> | undefined,
  text: string,
  isError: boolean,
  sources?: Set<string>,
): void {
  if (isError) return;
  const normTool = toolName.trim().toLowerCase();
  if (!normTool) return;
  if (normTool === 'sandbox_exec') {
    if (/\bexitCode=0\b/.test(text) && typeof input?.executable === 'string') {
      const exe = input.executable.trim().toLowerCase();
      const args = Array.isArray(input.args) ? input.args.map((a) => String(a).trim().toLowerCase()).filter(Boolean) : [];
      passed.add(normTool);
      sources?.add(`cmd:${exe}`);
      passed.add(args.length > 0 ? `${exe} ${args.join(' ')}` : exe);
    }
    return;
  }
  const effectiveTool = normTool === 'execute_dynamic_tool'
    ? String(input?.toolName ?? input?.tool_name ?? '').trim().toLowerCase()
    : normTool;
  passed.add(normTool);
  if (normTool === 'execute_dynamic_tool' && effectiveTool) passed.add(effectiveTool);
  if (sources && (!effectiveTool || !isEmptyEvidenceResult(effectiveTool, text))) {
    addEvidenceSources(sources, effectiveTool || normTool, input, text);
  }
}

/** Register the declarative loop check handlers onto a Pi ExtensionAPI. */
export function registerDeclarativeLoop(pi: ExtensionAPI, opts: DeclarativeLoopOptions): void {
  const required = opts.requiredChecks.map((c) => c.trim()).filter(Boolean);
  const episodicEnabled = Boolean(opts.workspaceRoot && opts.sessionId);
  if (required.length === 0 && !episodicEnabled) return;
  const maxRetries = Math.max(0, opts.maxAdjustRetries ?? DEFAULT_MAX_LOOP_ADJUST_RETRIES);
  const passed = new Set<string>();
  const sources = new Set<string>();
  let retries = 0;
  let localEpisodicCount = 0;
  let turnStartMs: number | undefined;
  const markTurnStart = () => { if (turnStartMs === undefined) turnStartMs = Date.now(); };
  const recordEpisodic = (ev: { kind: 'action_observation' | 'loop_outcome'; toolName?: string; ok?: boolean; summary: string; sources?: number; elapsedMs?: number }) => {
    localEpisodicCount += 1;
    if (opts.workspaceRoot && opts.sessionId) appendEpisodicEvent(opts.workspaceRoot, opts.sessionId, ev);
  };
  const currentEpisodicCount = () => (opts.workspaceRoot && opts.sessionId)
    ? countEpisodicEvents(opts.workspaceRoot, opts.sessionId)
    : localEpisodicCount;

  pi.on('before_agent_start', () => { markTurnStart(); return undefined; });
  pi.on('agent_start', () => { markTurnStart(); });
  pi.on('tool_result', (event) => {
    markTurnStart();
    const ev = event as {
      toolName?: string;
      input?: Record<string, unknown>;
      content?: ReadonlyArray<{ type?: string; text?: string }>;
      isError?: boolean;
    };
    const toolName = String(ev.toolName ?? '');
    const text = resultTextOf(ev.content);
    const isError = ev.isError === true;
    recordPassedCheckTokens(passed, toolName, ev.input, text, isError, sources);
    if (toolName) {
      recordEpisodic({ kind: 'action_observation', toolName, ok: !isError, summary: text || (isError ? 'error' : 'ok'), sources: sources.size });
    }
    return undefined;
  });

  pi.on('agent_end', () => {
    const elapsedMs = turnStartMs === undefined ? 0 : Math.max(0, Date.now() - turnStartMs);
    const secs = (elapsedMs / 1000).toFixed(1);
    const verdict = required.length === 0
      ? { done: true, missing: [] as string[] }
      : evaluateLoopCompletion(required, [...passed]);
    if (verdict.done || retries >= maxRetries) {
      recordEpisodic({
        kind: 'loop_outcome', ok: verdict.done, sources: sources.size, elapsedMs,
        summary: required.length === 0
          ? `completed (${sources.size} src, ${secs}s)`
          : (verdict.done ? `verified (${sources.size} src, ${secs}s)` : `stopped missing: ${verdict.missing.join(', ')}`),
      });
      const episodicEvents = currentEpisodicCount();
      opts.onLoopTelemetry?.({ retry: retries, maxRetries, elapsedMs, sources: sources.size, episodicEvents, missing: verdict.missing, done: verdict.done });
      if (required.length > 0) {
        opts.onWorkingStatus?.(false, verdict.done
          ? `Loop verified · ${secs}s · ${sources.size} source(s)`
          : `Loop stopped (${retries}/${maxRetries}) · ${secs}s · missing: ${verdict.missing.join(', ')}`);
      }
      passed.clear();
      sources.clear();
      retries = 0;
      turnStartMs = undefined;
      return;
    }
    retries += 1;
    const episodicEvents = currentEpisodicCount();
    opts.onLoopTelemetry?.({ retry: retries, maxRetries, elapsedMs, sources: sources.size, episodicEvents, missing: verdict.missing, done: false });
    opts.onWorkingStatus?.(true, `Loop Adjust ${retries}/${maxRetries} · +${secs}s · ${sources.size} source(s)`);
    const msg =
      `[LOOP CHECK FAILED — Adjust ${retries}/${maxRetries} | +${secs}s | sources=${sources.size}] ` +
      `Missing real verification check(s): ${verdict.missing.join(', ')}. ` +
      `Run the missing check(s) now and verify passing output before finishing.`;
    pi.sendMessage(
      { customType: DECLARATIVE_LOOP_ADJUST_TYPE, content: msg, display: true },
      { deliverAs: 'followUp', triggerTurn: true } as never,
    );
  });
}

/** Create the hidden inline extension enforcing declared `checks` at `agent_end`. */
export function createDeclarativeLoopExtension(opts: DeclarativeLoopOptions): InlineExtension {
  return {
    name: DECLARATIVE_LOOP_EXTENSION_NAME,
    hidden: true,
    factory: (pi) => registerDeclarativeLoop(pi, opts),
  };
}
