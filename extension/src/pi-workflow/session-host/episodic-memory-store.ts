/**
 * Three-tier Agent Memory — Local Episodic Event Store.
 *
 * Persists an append-only JSONL stream of Action -> Observation -> LoopOutcome
 * events under `.code-intel/sessions/<sessionId>/episodic-events.jsonl` so
 * episodic memory works locally (even without a backend engine run pin) and
 * survives context compaction.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface EpisodicEvent {
  readonly ts: string;
  readonly kind: 'action_observation' | 'loop_outcome';
  readonly toolName?: string;
  readonly ok?: boolean;
  readonly summary: string;
  readonly sources?: number;
  readonly elapsedMs?: number;
}

const DEFAULT_MAX_RECALL = 6;
const MAX_SUMMARY_CHARS = 160;

/** Resolve the per-session episodic JSONL file path inside `.code-intel/sessions/`. */
export function episodicStorePath(workspaceRoot: string, sessionId: string): string {
  const safeId = (sessionId || 'session').replace(/[^A-Za-z0-9_.-]/g, '_');
  return path.join(workspaceRoot, '.code-intel', 'sessions', safeId, 'episodic-events.jsonl');
}

function clampSummary(raw: string): string {
  const oneLine = (raw || '').replace(/\s+/g, ' ').trim();
  return oneLine.length <= MAX_SUMMARY_CHARS ? oneLine : `${oneLine.slice(0, MAX_SUMMARY_CHARS - 1)}…`;
}

/** Append one episodic event safely (fail-open so telemetry never breaks a turn). */
export function appendEpisodicEvent(
  workspaceRoot: string,
  sessionId: string,
  event: Omit<EpisodicEvent, 'ts' | 'summary'> & { summary: string },
): EpisodicEvent | undefined {
  if (!workspaceRoot || !sessionId) return undefined;
  const entry: EpisodicEvent = {
    ts: new Date().toISOString(),
    kind: event.kind,
    ...(event.toolName ? { toolName: event.toolName } : {}),
    ...(event.ok !== undefined ? { ok: event.ok } : {}),
    summary: clampSummary(event.summary),
    ...(event.sources !== undefined ? { sources: event.sources } : {}),
    ...(event.elapsedMs !== undefined ? { elapsedMs: event.elapsedMs } : {}),
  };
  try {
    const file = episodicStorePath(workspaceRoot, sessionId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, 'utf8');
    return entry;
  } catch {
    return undefined;
  }
}

/** Load the most recent episodic events for recall (oldest-to-newest order). */
export function loadRecentEpisodicEvents(
  workspaceRoot: string,
  sessionId: string,
  limit = DEFAULT_MAX_RECALL,
): EpisodicEvent[] {
  if (!workspaceRoot || !sessionId || limit <= 0) return [];
  const file = episodicStorePath(workspaceRoot, sessionId);
  try {
    if (!fs.existsSync(file)) return [];
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
    const slice = lines.slice(-limit);
    const out: EpisodicEvent[] = [];
    for (const line of slice) {
      try {
        out.push(JSON.parse(line) as EpisodicEvent);
      } catch { /* skip malformed line */ }
    }
    return out;
  } catch {
    return [];
  }
}

/** Count total recorded episodic events for a session. */
export function countEpisodicEvents(workspaceRoot: string, sessionId: string): number {
  if (!workspaceRoot || !sessionId) return 0;
  const file = episodicStorePath(workspaceRoot, sessionId);
  try {
    if (!fs.existsSync(file)) return 0;
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).length;
  } catch {
    return 0;
  }
}

/** Format a compact recall block suitable for prompt anchoring after compaction. */
export function formatEpisodicRecallBlock(events: readonly EpisodicEvent[]): string {
  if (events.length === 0) return '';
  const rows = events.map((e) => {
    const badge = e.kind === 'loop_outcome'
      ? `[loop:${e.ok ? 'done' : 'stop'}]`
      : `[${e.toolName || 'action'}:${e.ok === false ? 'err' : 'ok'}]`;
    return `- ${badge} ${e.summary}`;
  });
  return `[EPISODIC MEMORY — recent events]\n${rows.join('\n')}`;
}
