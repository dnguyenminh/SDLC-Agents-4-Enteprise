/**
 * SA4E-445 Vòng 6.2 (bổ sung) — the COMPACTION METRICS artifact (on disk).
 *
 * WHY: the counters of the compaction lived ONLY in the worker-loop state — a
 * RAM object that dies with the worker ⇒ the live E2E could not measure them.
 *
 * THE FILE: `{workspaceRoot}/.pi/sessions/{sessionId}/compaction-metrics.json`
 * (the session-scoped pattern of `evidence-store.json`). It NEVER touches the
 * evidence store: the evidence of a worker is merged into the store of the
 * COORDINATOR ⇒ a foreign row there pollutes the coordinator report.
 * FAIL-OPEN: a write that fails is LOGGED and ignored (the worker never breaks).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';

/** The counters of ONE compaction (`trips` = the LATEST value — it is a level). */
export interface CompactionMetrics {
  trips?: number;
  compactionLlmCalls?: number;
  totalCompactionMs?: number;
  compactionFoldPasses?: number;
  /**
   * SA4E-445 Vòng 6.2 (TA fix F9): the number of trips whose fold FAILED
   * (the ratio guard rejected the reply ⇒ the heuristic carried the trip).
   * It is 0/1 per trip and it ADDS UP over the session.
   */
  compactionFoldFailed?: number;
  /**
   * SA4E-445 Vòng 6.2 (HM4): the number of digests the LLM REALLY wrote
   * (`source === 'llm'`). It closes the blind spot of the metrics — without
   * it a heuristic digest looked exactly like a model-written one.
   */
  digestLlmSucceeded?: number;
  /**
   * SA4E-445 Vòng 6.2 (HM4): the number of digests that fell back to the
   * heuristic (or to the empty digest) — `source !== 'llm'`.
   */
  digestFallbackCount?: number;
}

/** The file shape of `compaction-metrics.json` (the counters are NOT optional). */
export type CompactionMetricsFile = Required<CompactionMetrics> & { sessionId: string; updatedAt: string };

/** The absolute path of the metrics file of ONE session. */
export function compactionMetricsPath(sessionId: string, workspaceRoot: string): string {
  return path.join(workspaceRoot, '.code-intel', 'sessions', sessionId, 'compaction-metrics.json');
}

/** The counters of an EMPTY artifact. */
function emptyMetrics(sessionId: string): CompactionMetricsFile {
  const now = new Date().toISOString();
  return {
    sessionId, trips: 0, compactionLlmCalls: 0, totalCompactionMs: 0,
    compactionFoldPasses: 0, compactionFoldFailed: 0,
    digestLlmSucceeded: 0, digestFallbackCount: 0, updatedAt: now,
  };
}

/** Read the artifact (missing/corrupt → the empty counters). */
function readMetrics(file: string, sessionId: string): CompactionMetricsFile {
  try {
    if (!fs.existsSync(file)) return emptyMetrics(sessionId);
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<CompactionMetricsFile>;
    return { ...emptyMetrics(sessionId), ...parsed, sessionId };
  } catch {
    return emptyMetrics(sessionId);
  }
}

/** Merge the incoming counters into the stored ones (the counters ADD UP). */
function mergeMetrics(base: CompactionMetricsFile, incoming: CompactionMetrics): CompactionMetricsFile {
  return {
    ...base,
    trips: incoming.trips ?? base.trips,
    compactionLlmCalls: base.compactionLlmCalls + (incoming.compactionLlmCalls ?? 0),
    totalCompactionMs: base.totalCompactionMs + (incoming.totalCompactionMs ?? 0),
    compactionFoldPasses: base.compactionFoldPasses + (incoming.compactionFoldPasses ?? 0),
    compactionFoldFailed: base.compactionFoldFailed + (incoming.compactionFoldFailed ?? 0),
    digestLlmSucceeded: base.digestLlmSucceeded + (incoming.digestLlmSucceeded ?? 0),
    digestFallbackCount: base.digestFallbackCount + (incoming.digestFallbackCount ?? 0),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Write the compaction metrics of ONE session (fail-open — NEVER throws).
 * The counters ADD UP (the artifact is the total of the session); `trips`
 * keeps the LATEST value (the number of trips is a level, not a sum).
 */
export function writeCompactionMetrics(
  sessionId: string, workspaceRoot: string, metrics: CompactionMetrics,
): void {
  if (!sessionId || !workspaceRoot) return;
  const file = compactionMetricsPath(sessionId, workspaceRoot);
  try {
    const merged = mergeMetrics(readMetrics(file, sessionId), metrics);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(merged, null, 2), 'utf8');
  } catch (err) {
    logger.warn('[WorkerCompactionMetrics] failed to write the metrics artifact', { error: String(err) });
  }
}
