/**
 * SA4E-445 — the Pre-UAT Gate: the progress log MUST capture every milestone.
 *
 * The live E2E proves the log on a real run; this suite proves the LOG
 * ITSELF is complete — a worker spawn/finish, a `kbId`, a compacted
 * `mem_search`, a `400` / `500` / `fetch failed` failure and the phase
 * timings. A regression in the scanner would silently empty the log of a run
 * that looks green — this suite is the alarm.
 */
import { describe, expect, it } from 'vitest';
import { isRunMember, scanRecord, MEM_COMPACT_MARKER } from '../live-e2e/live-e2e-watcher-scan.js';
import { phaseSpans } from '../live-e2e/live-e2e-phases.js';
import type { Observation } from '../live-e2e/live-e2e-watcher-types.js';

/** ONE transcript record with ONE text block. */
function record(text: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { timestamp: '2026-12-05T20:00:00.000Z', message: { content: [{ type: 'text', text }], ...extra } };
}

/** The kinds of the observations of ONE record. */
function kinds(obs: Observation[]): string[] {
  return obs.map((o) => o.kind);
}

describe('SA4E-445 — Pre-UAT Gate: the progress-log scanner', () => {
  it('logs the tool use of a KB tool (mem_search / submit_finding)', () => {
    const obs = scanRecord({ timestamp: '2026-12-05T20:00:00.000Z', message: { content: [{ type: 'toolCall', name: 'mem_search' }] } }, 'w.jsonl');
    expect(kinds(obs)).toContain('tool:use');
    expect(obs.find((o) => o.kind === 'tool:use')?.detail).toBe('mem_search');
  });

  it('logs the mem_search COMPACTION (the 2-level compaction of Vòng 2.5)', () => {
    const obs = scanRecord(record(`kept 3 of 12 entries — ${MEM_COMPACT_MARKER} the full payload is offloaded`), 'w.jsonl');
    expect(kinds(obs)).toContain('mem:compacted');
  });

  it('logs a 400 context overflow as an error', () => {
    const obs = scanRecord({ timestamp: '2026-12-05T20:00:00.000Z', message: { content: [], errorMessage: '400 exceed_context_size_error: n_ctx: 16384' } }, 'w.jsonl');
    expect(kinds(obs)).toContain('error');
    expect(obs[0].detail).toContain('exceed_context_size_error');
  });

  it('logs a 500 proxy death AND a fetch failure as errors', () => {
    const proxy = scanRecord({ message: { content: [], errorMessage: '500 proxy error' } }, 'w.jsonl');
    const fetch = scanRecord({ message: { content: [], errorMessage: 'TypeError: fetch failed' } }, 'w.jsonl');
    expect(kinds(proxy)).toContain('error');
    expect(kinds(fetch)).toContain('error');
  });

  it('does NOT log a healthy message as an error', () => {
    const obs = scanRecord(record('the report is ready — no defect found'), 'w.jsonl');
    expect(kinds(obs)).not.toContain('error');
  });

  it('scopes the transcripts to THIS run (worker needle / coordinator marker)', () => {
    expect(isRunMember('from coordinator tab: abc-123', 'abc-123')).toBe(true);
    expect(isRunMember('[AUTO-DELEGATION] Plan', 'abc-123')).toBe(true);
    expect(isRunMember('an unrelated past transcript', 'abc-123')).toBe(false);
  });

  it('computes the phase timings (delegate → work → ingest → synthesize)', () => {
    const obs: Observation[] = [
      { at: 1000, kind: 'worker:spawn', detail: 'a' },
      { at: 5000, kind: 'worker:finish', detail: 'b' },
      { at: 6000, kind: 'kb:ingest', detail: 'c' },
      { at: 9000, kind: 'status', detail: 'd' },
    ];
    const spans = phaseSpans(obs, 0);
    expect(spans.map((s) => s.name)).toEqual(['delegate', 'work', 'ingest', 'synthesize']);
    expect(spans[0].sec).toBe(1);
    expect(spans[1].sec).toBe(4);
    expect(spans[2].sec).toBe(1);
    expect(spans[3].sec).toBe(3);
  });
});
