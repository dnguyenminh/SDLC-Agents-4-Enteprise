/**
 * Programmatic chat runner — drives the real SDLC Chat production path
 * (ChatPanelProvider.routeMessage → MessageHandler → PiWorkflowAdapter)
 * and collects stream/tool/error outputs into a JSON-serializable summary.
 */
import type { ChatExtToWebviewMessage, ChatWebviewToExtMessage } from "../message-protocol";

export interface ProgrammaticChatOptions { tabId?: string; timeoutMs?: number; }
/**
 * SA4E-445 — tab-id resolution sources (extracted from
 * ChatPanelProvider.resolveProgrammaticTabId).
 */
export interface ProgrammaticTabIdSources {
  requested?: string;
  engineTabId?: string;
  turnTabId?: string;
  lastActiveTabId?: string;
}
/**
 * Resolve the tab a programmatic prompt belongs to: explicit request first,
 * then the engine's active tab, the turn's tab, the last saved tab, else "CHAT".
 */
export function resolveTabIdFromSources(sources: ProgrammaticTabIdSources): string {
  const candidates = [sources.requested, sources.engineTabId, sources.turnTabId, sources.lastActiveTabId];
  const clean = candidates.find((t) => t && t.trim() && t.trim() !== "default")?.trim();
  return clean ?? "CHAT";
}
export interface ProgrammaticToolCallSummary { name: string; status?: string; }
export interface ProgrammaticChatResult {
  ok: boolean;
  tabId: string;
  response: string;
  toolCalls: ProgrammaticToolCallSummary[];
  errors: string[];
  enginePin?: unknown;
  contextUsage?: unknown;
}
export interface ProgrammaticChatDeps {
  focusView?: () => PromiseLike<unknown> | void;
  onEngineMessage: (listener: (msg: ChatExtToWebviewMessage) => void) => { dispose: () => void };
  routeMessage: (msg: ChatWebviewToExtMessage) => void;
  resolveTabId: (requested?: string) => string;
  getEnginePin?: (tabId: string) => Promise<unknown>;
  getContextUsage?: (tabId: string) => unknown;
  /** DEFECT-CHAT16K-11: abort the active turn on timeout so it never becomes a zombie. */
  cancelTurn?: (tabId: string) => void;
}

interface CollectorState {
  tabId: string;
  streamId?: string;
  chunks: string[];
  finalFallback: string;
  tools: Map<string, ProgrammaticToolCallSummary>;
  errors: string[];
}

const DEFAULT_TIMEOUT_MS = 180_000;
const META_COMPLETE_RE = /^Node .+ completed in \d+ms$/;

function matchesTurn(msg: ChatExtToWebviewMessage, state: CollectorState): boolean {
  const raw = msg as Record<string, unknown>;
  const origin = typeof raw.originTabId === "string" ? raw.originTabId : undefined;
  if (origin && origin !== state.tabId) return false;
  const msgStream = typeof raw.streamId === "string" ? raw.streamId : undefined;
  return !(state.streamId && msgStream && msgStream !== state.streamId);
}

function collectMessage(msg: ChatExtToWebviewMessage, state: CollectorState, settle: () => void): void {
  if (msg.type === "chat:toolCall") {
    state.tools.set(msg.toolCall.id || `tool-${state.tools.size}`, { name: msg.toolCall.name, status: msg.toolCall.status });
  } else if (msg.type === "chat:toolCallUpdate") {
    const prev = state.tools.get(msg.id);
    if (prev) prev.status = msg.status;
  } else if (msg.type === "chat:streamChunk") {
    if (!state.streamId && msg.streamId) state.streamId = msg.streamId;
    if (msg.eventType === "token" && msg.content) state.chunks.push(msg.content);
    if (msg.eventType === "error" && msg.content) state.errors.push(msg.content);
  } else if (msg.type === "chat:streamComplete") {
    if (msg.finalContent && !META_COMPLETE_RE.test(msg.finalContent)) state.finalFallback = msg.finalContent;
    settle();
  } else if (msg.type === "chat:error") {
    state.errors.push(msg.code ? `${msg.code}: ${msg.message}` : msg.message);
    settle();
  }
}

async function readOptional<T>(fn?: () => Promise<T> | T): Promise<T | undefined> {
  try { return fn ? await fn() : undefined; } catch { return undefined; }
}

function buildSummary(state: CollectorState, enginePin: unknown, contextUsage: unknown): ProgrammaticChatResult {
  return {
    ok: state.errors.length === 0,
    tabId: state.tabId,
    response: state.chunks.length > 0 ? state.chunks.join("") : state.finalFallback,
    toolCalls: Array.from(state.tools.values()),
    errors: [...state.errors],
    ...(enginePin !== undefined ? { enginePin } : {}),
    ...(contextUsage !== undefined ? { contextUsage } : {}),
  };
}

async function waitForTurn(text: string, deps: ProgrammaticChatDeps, state: CollectorState, timeoutMs: number): Promise<void> {
  let done = false;
  let release!: () => void;
  const settled = new Promise<void>((r) => { release = r; });
  const settle = (): void => { if (!done) { done = true; release(); } };
  const sub = deps.onEngineMessage((msg) => { if (matchesTurn(msg, state)) collectMessage(msg, state, settle); });
  const timer = setTimeout(() => {
    state.errors.push(`TIMEOUT: chat turn exceeded ${timeoutMs}ms`);
    try { deps.cancelTurn?.(state.tabId); } catch { /* best-effort cancel */ }
    settle();
  }, timeoutMs);
  try {
    deps.routeMessage({ type: "chat:userMessage", text, tabId: state.tabId });
    await settled;
  } catch (err) {
    state.errors.push((err as Error).message || String(err));
  } finally {
    clearTimeout(timer);
    sub.dispose();
  }
}

export async function runProgrammaticChatPrompt(
  text: string,
  deps: ProgrammaticChatDeps,
  opts?: ProgrammaticChatOptions,
): Promise<ProgrammaticChatResult> {
  const tabId = deps.resolveTabId(opts?.tabId);
  if (!text || !text.trim()) {
    return { ok: false, tabId, response: "", toolCalls: [], errors: ["Prompt text is required"] };
  }
  const timeoutMs = opts?.timeoutMs && opts.timeoutMs > 0 ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
  const state: CollectorState = { tabId, chunks: [], finalFallback: "", tools: new Map(), errors: [] };
  try { await deps.focusView?.(); } catch { /* fail-open */ }
  await waitForTurn(text, deps, state, timeoutMs);
  const enginePin = await readOptional(() => deps.getEnginePin?.(tabId));
  const contextUsage = await readOptional(() => deps.getContextUsage?.(tabId));
  return buildSummary(state, enginePin, contextUsage);
}
