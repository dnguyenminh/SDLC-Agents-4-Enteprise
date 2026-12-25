/**
 * SA4E-445 — offload the FULL capped thinking to the Session Temp KB before
 * the thinking-budget continuation cuts it.
 *
 * LIVE DEFECT: when the thinking cap tripped (32K tier = 8,000 chars),
 * `buildThinkingBudgetContinuationPrompt` kept only a ~500-char anchor — the
 * model re-derived every conclusion from scratch (wasted reasoning) or lost
 * file/line evidence it had already found.
 *
 * THE FIX reuses the EXISTING compaction pipeline (no new system):
 *   - `TempKbCompactionStore` (the same store the historical thinking
 *     compactor uses — same `temp-kb-compaction.json`, same dedupe by
 *     `sourceKey`, same backend-KB mirror for the `kbId`);
 *   - `extractThinkingKeyPoints` for the deterministic file/fact/dead-end
 *     digest.
 *
 * FAIL-OPEN contract: a missing `sessionId` or ANY store error must never
 * crash the turn — the caller falls back to the legacy short-anchor prompt.
 */

import { extractThinkingKeyPoints } from '../transcript-compaction/thinking-key-points.js';
import {
  getOrCreateTempKbStore,
  hashCompactionKey,
} from '../session-host/temp-kb-compaction-store.js';
import type { ThinkingKeyPoints } from '../session-host/models/temp-kb-compaction.js';

/** The identity + payload the cap continuation needs to offload the thinking. */
export interface ThinkingCapKbContext {
  /** The session id — REQUIRED for the store; missing ⇒ digest-only (fail-open). */
  sessionId?: string;
  /** The workspace root (the store file lives under `<root>/.pi/sessions/`). */
  workspaceRoot?: string;
  /** Which batch/continuation of the turn tripped (the store's turnIndex). */
  turnIndex?: number;
  /** The FULL thinking text accumulated during the turn (pre-cut). */
  fullThinking?: string;
}

/** The result of the offload attempt (all fields safe to render into a prompt). */
export interface ThinkingCapOffload {
  /** The Temp-KB entry id (`tkb-<n>`) — undefined when offloading failed open. */
  tkbId?: string;
  /** The deterministic key points of the thinking (always present). */
  keyPoints: ThinkingKeyPoints;
}

/** Hard cap of the accumulated thinking buffer (memory safety, keeps the tail). */
const MAX_OFFLOAD_THINKING_CHARS = 100_000;

/** True when the thinking carries enough substance to be worth offloading. */
function worthOffloading(text: string, kp: ThinkingKeyPoints): boolean {
  const hasPoints = kp.fileLineRefs.length > 0 || kp.verifiedFacts.length > 0 || kp.deadEnds.length > 0;
  return hasPoints && text.trim().length >= 80;
}

/**
 * Offload the full capped thinking into the Session Temp KB. FAIL-OPEN:
 * returns a digest-only result (no `tkbId`) when there is no session, the
 * thinking is too thin, or the store throws.
 */
export function offloadCappedThinkingToTempKb(kb: ThinkingCapKbContext): ThinkingCapOffload {
  const full = (kb.fullThinking ?? '').slice(-MAX_OFFLOAD_THINKING_CHARS);
  const keyPoints = extractThinkingKeyPoints(full);
  if (!kb.sessionId || !worthOffloading(full, keyPoints)) {
    return { keyPoints };
  }
  try {
    const store = getOrCreateTempKbStore(kb.sessionId, kb.workspaceRoot);
    const entry = store.offload({
      sessionId: store.sessionId,
      workspaceRoot: store.workspaceRoot,
      sourceKey: hashCompactionKey('thinking', full),
      kind: 'thinking',
      turnIndex: kb.turnIndex ?? 0,
      rawContent: full,
      digest: keyPoints.digest || full.slice(0, 180),
      fileLineRefs: keyPoints.fileLineRefs,
      verifiedFacts: keyPoints.verifiedFacts,
      deadEnds: keyPoints.deadEnds,
    });
    return { tkbId: entry.id, keyPoints };
  } catch {
    return { keyPoints }; // fail-open: the legacy short-anchor prompt still works
  }
}

/** The compact key-points lines of the digest (bounded, no tool lists). */
export function keyPointDigestLines(kp: ThinkingKeyPoints): string[] {
  const lines: string[] = [];
  if (kp.fileLineRefs.length > 0) lines.push(`Key files seen: ${kp.fileLineRefs.join(', ')}`);
  for (const fact of kp.verifiedFacts) lines.push(`- ${fact}`);
  for (const dead of kp.deadEnds) lines.push(`- Dead end: ${dead}`);
  return lines.slice(0, 8).map((l) => l.slice(0, 160));
}

/** The KB reference line (only when the full text actually landed in the KB). */
export function tempKbReferenceLine(tkbId: string | undefined): string[] {
  if (!tkbId) return [];
  return [`[Full reasoning saved to Temp KB: ${tkbId} — retrieve via mem_search/mem_get if needed]`];
}
