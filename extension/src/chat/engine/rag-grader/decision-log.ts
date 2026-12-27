/**
 * SA4E-472 (AC-F.6) — decision log + false-block-rate metric. A "false block" is a question the gate
 * skipped that then needed retrieval anyway (the agent called a KB tool in the same session).
 * Only the query hash is logged — never the question text or segment content.
 */
import { createHash } from 'node:crypto';
import { logger } from '../../../logger';
import type { RetrievalDecisionRecord } from '../../../pi-agent/models/RetrievalGate';

/** Short, non-reversible id of a query for logs. */
export function hashQuery(query: string): string {
  return createHash('sha256').update(query).digest('hex').slice(0, 12);
}

export class RetrievalGateMetrics {
  private skips = 0;
  private falseBlocks = 0;
  private decisions = 0;
  private readonly skippedSessions = new Set<string>();

  recordDecision(record: RetrievalDecisionRecord): void {
    this.decisions++;
    if (record.decision !== 'SKIP_RETRIEVE') return;
    this.skips++;
    if (record.sessionId) this.skippedSessions.add(record.sessionId);
  }

  /** Call when a KB retrieval tool runs in a session: counts once if that session had a SKIP. */
  noteRetrievalToolCall(sessionId: string): void {
    if (!this.skippedSessions.delete(sessionId)) return;
    this.falseBlocks++;
  }

  snapshot(): { decisions: number; skips: number; falseBlocks: number; falseBlockRate: number } {
    const falseBlockRate = this.skips === 0 ? 0 : this.falseBlocks / this.skips;
    return { decisions: this.decisions, skips: this.skips, falseBlocks: this.falseBlocks, falseBlockRate };
  }
}

/** Log one decision record (info) and feed the metrics. */
export function logDecision(record: RetrievalDecisionRecord, metrics: RetrievalGateMetrics): void {
  metrics.recordDecision(record);
  logger.info('retrieval gate decision', { ...record });
}
