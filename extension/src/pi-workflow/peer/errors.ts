/**
 * SA4E-369 — PeerError factory + descriptive message templates (FSD §9.1).
 * Messages travel in the pi-a2a envelope shape (error.code + error.message, D4).
 * Never includes peer message/reply content (§7.3).
 */
import type { PeerError, PeerErrorCode } from './types.js';

/** Builds a PeerError — the ONLY way peer errors are constructed. */
export function peerError(code: PeerErrorCode, message: string, details?: Record<string, unknown>): PeerError {
  return details ? { code, message, details } : { code, message };
}

/** Formats numbers with group separators (en-US) for stable error copy, e.g. 16001 -> "16,001". */
const fmt = (n: number): string => n.toLocaleString('en-US');

/** Descriptive message templates, one per error code (TDD §5.8 matrix). */
export const PEER_MESSAGES = {
  PEER_001: (tabId: string): string =>
    `Peer tab ${tabId} is not available. Open the target tab and retry.`,
  PEER_002: (): string => 'Cannot send a peer task to the same tab.',
  PEER_003: (tabId: string, reason: string): string => `Peer task failed in ${tabId}: ${reason}`,
  PEER_004: (pair: string, cap: number): string =>
    `Anti-loop guard: ping-pong cap (${cap}) reached for pair ${pair}. Send a message in either tab to continue.`,
  PEER_005_RATE: (tabId: string): string =>
    `Rate limit: tab ${tabId} received too many peer tasks in the last 60s. Retry shortly.`,
  PEER_005_QUEUE: (tabId: string, cap: number): string =>
    `Peer inbox for tab ${tabId} is full (${cap} queued). Retry shortly.`,
  PEER_006: (taskId: string): string =>
    `Peer task ${taskId} did not complete in time. It may still finish — check with peer_status.`,
  PEER_007: (tabId: string, reason: string): string =>
    `Peer task rejected by context governance in ${tabId}: ${reason}`,
  PEER_008: (taskId: string): string => `Unknown peer task ${taskId}.`,
  PEER_009: (taskId: string): string => `Peer task ${taskId} cancelled: target tab closed.`,
  PEER_010: (length: number, max: number): string =>
    `Peer message is too large (${fmt(length)} > ${fmt(max)} characters). Split the message and resend.`,
  // SA4E-369 fix batch (review): empty payloads share PEER_010's code, but the
  // "too large" copy was misleading for length 0 — distinguishable message
  // (same code, which tools/tests keep asserting).
  PEER_010_EMPTY: (): string => 'Peer message is empty. Provide the message content and resend.',
  PEER_010_FORGERY: (): string =>
    'Peer message rejected: content contains forged provenance markers ("--- begin/end peer content ---" framing). ' +
    'Content is treated as DATA — remove the framing and resend.',
  // Group C: two-way accept/reject protocol (never contains peer message content, BR-12).
  PEER_011: (role: string, reason: string): string =>
    `Task is outside the responsibility of ${role}: ${reason}`,
  PEER_012: (tabId: string, role: string): string =>
    `Peer tab ${tabId} (${role}) is busy with another turn. Retry shortly or use another agent.`,
  PEER_013: (reasons: readonly string[]): string =>
    `Request could not be delegated (${reasons.join('; ')}). Continue the task and mark the item unverified.`,
  // SA4E-445 D2: the caller is unknown (deregistered) or its workspace root is
  // empty — spawning from it would create a worker bound to the process cwd
  // (reads/writes OUTSIDE the workspace). Fail fast, zero state.
  PEER_014: (tabId: string, reason: string): string =>
    `Cannot spawn a worker from tab ${tabId}: ${reason}. The caller's workspace root is unknown, so the child would run outside the workspace. Re-register the caller tab and retry.`,
  // SA4E-445 fix #7: a scope has at most ONE live owner. The refusal names the
  // owner so the model can WAIT for it instead of spawning a duplicate.
  PEER_015: (scope: string, owner: string): string =>
    `Scope "${scope}" is already owned by a live agent (${owner}). Do NOT spawn a second worker for it — wait for the owner or query peer_agents.`,
  TEARDOWN: (): string => 'Extension host shutting down; peer task state discarded (BR-12).',
} as const;

/** SEC-04: internal-looking raw errors never cross tabs — this is the fallback. */
export const CURATED_FALLBACK_REASON = 'session turn failed (details in local log)';
