/**
 * The manual controller (SA4E-445 B3).
 *
 * Owns the state the manual needs across a session: the facts that were
 * learned, the observations of the CURRENT turn, and the files the turn
 * edited. The Pi wiring lives in `manual-extension.ts` — this file is the
 * behaviour, so it can be reasoned about (and tested) without a Pi API.
 *
 * The injection is a Pi PROMPT SECTION (`sdlc_manual`), the same lever
 * TokenEconomizer uses. It is set on EVERY prompt, not only the first: Pi
 * diffs the sections between runs, so a prompt that omits the section records
 * it as REMOVED and the facts are gone — and a resumed conversation must be
 * given the same text again, because Pi replays the system entries of the
 * leading system message into every request.
 */
import type { BeforeAgentStartEvent, ToolResultEvent } from '@earendil-works/pi-coding-agent';
import { logger } from '../../logger.js';
import { ManualStore } from './manual-store.js';
import { observeSegment, unwrap } from './observe.js';
import type { Observation } from './observe.js';

/** The prompt section the manual is injected under. */
export const MANUAL_SECTION = 'sdlc_manual';

/** The shell tools whose calls are observed. */
const SHELL_TOOLS = new Set(['bash', 'powershell', 'sandbox_exec', 'shell', 'exec']);

/** Options of the manual controller. */
export interface ManualControllerOptions {
  workspaceRoot: string;
  role?: string;
  /** Set false to stop injecting and learning. */
  enabled?: boolean;
}

/** The section a conversation that already holds messages carries. */
export function carriedSection(entries: ReadonlyArray<unknown>): string {
  let text = '';
  for (const entry of entries) {
    const e = entry as {
      type?: string;
      systemMessage?: { sections?: Record<string, string> };
      message?: { role?: string; sections?: Record<string, string> };
    };
    if (e?.type === 'compaction' && e.systemMessage?.sections) {
      text = e.systemMessage.sections[MANUAL_SECTION] ?? '';
    } else if (e?.type === 'message' && e.message?.role === 'system' && e.message.sections) {
      text = e.message.sections[MANUAL_SECTION] ?? '';
    }
  }
  const open = `<${MANUAL_SECTION}>\n`;
  const close = `\n</${MANUAL_SECTION}>`;
  if (text.startsWith(open) && text.endsWith(close)) return text.slice(open.length, text.length - close.length);
  return text;
}

/** Reads the text of a tool result. */
function resultText(content: ReadonlyArray<{ type?: string; text?: string }> | undefined): string {
  return (content ?? [])
    .filter((c): c is { type: 'text'; text: string } => c?.type === 'text')
    .map((c) => c.text)
    .join('\n');
}

/** The observations of one tool call (empty for a non-shell call). */
function observationsOf(
  toolName: string,
  input: Record<string, unknown>,
  text: string,
  failed: boolean,
): Observation[] {
  if (!SHELL_TOOLS.has(toolName)) return [];
  const command = typeof input.command === 'string' ? input.command : '';
  if (!command) return [];
  return [observeSegment(unwrap(command), text, !failed && !text.match(/error|failed/i))];
}

/** The files one tool call edited. */
function editedFilesOf(toolName: string, input: Record<string, unknown>): string[] {
  if (toolName !== 'write' && toolName !== 'edit') return [];
  const path = input.path ?? input.filePath ?? input.file_path;
  return typeof path === 'string' ? [path.replace(/\\/g, '/').split('/').pop() ?? path] : [];
}

/**
 * The manual of one session.
 *
 * `observe` collects what the turn did; `render` turns the learned facts into
 * the prompt section; `fold` gives the turn's evidence back to the store.
 *
 * SA4E-454 1B-A: the manual is FROZEN at `onSessionStart` (all tiers) — it
 * is NOT re-read from the store during the session. The `onAgentEnd` fold
 * only affects FUTURE sessions (the current session keeps the frozen manual).
 */
export class ManualController {
  private readonly store: ManualStore;
  private manual = '';
  private manualFrozen = false;
  private observations: Observation[] = [];
  private readonly edited = new Set<string>();

  constructor(private readonly opts: ManualControllerOptions) {
    this.store = ManualStore.load(opts.workspaceRoot);
  }

  /** Reads the manual a resumed conversation already carries and FREEZES it. */
  onSessionStart(entries: ReadonlyArray<unknown>): void {
    this.manual = carriedSection(entries) || this.store.render() || '';
    this.manualFrozen = true;
  }

  /** Starts a fresh turn. */
  onAgentStart(): void {
    this.observations = [];
    this.edited.clear();
  }

  /** Folds one tool result into the turn's evidence. */
  onToolResult(event: ToolResultEvent): void {
    if (this.opts.enabled === false) return;
    try {
      const input = event.input ?? {};
      this.observations.push(...observationsOf(event.toolName, input, resultText(event.content), event.isError === true));
      for (const file of editedFilesOf(event.toolName, input)) this.edited.add(file);
    } catch (err) {
      logger.warn('ECONOMIZER_MANUAL_OBSERVE_FAILED', { error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** Puts the FROZEN manual on the prompt (never re-renders from store). */
  onBeforeAgentStart(event: BeforeAgentStartEvent): void {
    if (this.opts.enabled === false) return;
    if (!this.manualFrozen) {
      // First agent in session: render from store to seed the frozen manual
      const rendered = this.store.render();
      if (rendered) this.manual = rendered;
      this.manualFrozen = true;
    }
    if (!this.manual) return;
    event.systemPromptOptions.sections = {
      ...(event.systemPromptOptions.sections ?? {}),
      [MANUAL_SECTION]: this.manual,
    };
  }

  /** Folds the finished turn back into what was learned — for FUTURE sessions. */
  onAgentEnd(): void {
    if (this.opts.enabled === false) return;
    try {
      this.store.fold({ observations: this.observations, editedFiles: [...this.edited] }, Date.now());
    } catch (err) {
      logger.warn('ECONOMIZER_MANUAL_FOLD_FAILED', { error: err instanceof Error ? err.message : String(err) });
    }
  }
}
