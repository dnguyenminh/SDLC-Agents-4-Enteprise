/**
 * SA4E-445 — the LIVE progress collector of the Real-LLM E2E.
 *
 * The E2E runs headless: there is no webview to render the stream, so this
 * collector turns the engine events into a JSONL progress log (worker spawn /
 * finish, kbId, mem_search compaction, 400 / 500 / fetch-failed errors) that
 * the run manifest points at.
 *
 * NOTHING here filters or hides a failure — the gate reads the same log.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';

/** ONE progress line of the run. */
export interface LiveE2eProgress {
  at: string;
  kind: string;
  detail: string;
  meta?: Record<string, unknown>;
}

/** The error patterns the gate treats as an environment failure. */
export const ENV_ERROR_PATTERNS = [
  /500\s+proxy/i,
  /fetch failed/i,
  /ECONNREFUSED/i,
  /exceed_context_size_error/i,
];

/** Is this detail an environment-level failure (the endpoint died)? */
export function isEnvError(detail: string): boolean {
  return ENV_ERROR_PATTERNS.some((re) => re.test(detail));
}

/** Collect the live progress of ONE run (written to a JSONL file). */
export class LiveE2eProgressLog {
  private readonly lines: LiveE2eProgress[] = [];
  private readonly startedAt = Date.now();

  constructor(private readonly file: string) {}

  /** Append ONE progress line (and echo it to stdout). */
  push(kind: string, detail: string, meta?: Record<string, unknown>): void {
    const line: LiveE2eProgress = { at: new Date().toISOString(), kind, detail, ...(meta ? { meta } : {}) };
    this.lines.push(line);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.appendFileSync(this.file, `${JSON.stringify(line)}\n`, 'utf8');
    console.log(`[live-e2e] ${kind}: ${detail}`);
  }

  /** Handle ONE engine event (the adapter's `onEvent` sink). */
  handle(msg: ChatExtToWebviewMessage): void {
    const type = (msg as { type?: string }).type ?? 'unknown';
    if (type === 'chat:toolCall') {
      const call = (msg as { toolCall?: { name?: string } }).toolCall;
      this.push('tool:call', call?.name ?? '(unnamed)');
      return;
    }
    if (type === 'chat:toolCallUpdate') {
      const call = (msg as { id?: string; status?: string; result?: string }).result ?? '';
      this.push('tool:update', `${(msg as { status?: string }).status ?? 'update'}${call ? ` — ${call.slice(0, 200)}` : ''}`);
      return;
    }
    if (type === 'chat:error') {
      const e = msg as { code?: string; message?: string };
      this.push('error', `${e.code ?? 'ERROR'}: ${e.message ?? ''}`);
      return;
    }
    if (type === 'chat:workingStatus') {
      const s = msg as { label?: string; working?: boolean };
      this.push('status', `${s.working ? 'busy' : 'idle'} — ${s.label ?? ''}`);
    }
  }

  /** The elapsed milliseconds of the run. */
  elapsedMs(): number {
    return Date.now() - this.startedAt;
  }

  /** Every collected line (the manifest carries the count). */
  all(): LiveE2eProgress[] {
    return this.lines;
  }
}
