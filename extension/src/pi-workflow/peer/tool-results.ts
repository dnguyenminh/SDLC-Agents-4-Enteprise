/**
 * Shared result helpers of the peer tools (extracted from tools.ts so peer-send-execute.ts can reuse them).
 */
import type { PeerError, PeerErrorEnvelope } from './types.js';

/** True for the pi-a2a error envelope `{ error: { code, … } }` (the shape of every peer failure). */
export function isErrorEnvelope(result: unknown): boolean {
  const error = (result as { error?: { code?: unknown } } | null | undefined)?.error;
  return typeof error === 'object' && error !== null && typeof error.code === 'string';
}

/**
 * MCP-style text result: JSON in `content`, structured copy in `details`.
 *
 * An error envelope is returned with `isError: true` (the SDK agent loop reads
 * `result.isError`): a failed peer call must COUNT as a failed tool call, otherwise
 * the repetitive guard never sees a 40-times-repeated failure (live 2026-12-23, PEER_002).
 */
export function textResult(result: unknown): unknown {
  const base = { content: [{ type: 'text' as const, text: JSON.stringify(result) }], details: result };
  return isErrorEnvelope(result) ? { ...base, isError: true } : base;
}

/** Wraps bus rejections into the pi-a2a error envelope (D4 §3.5). */
export function envelopeOf(err: unknown): PeerErrorEnvelope {
  const peer = err as Partial<PeerError>;
  if (peer && typeof peer.code === 'string' && peer.code.startsWith('PEER_')) {
    return { error: { code: peer.code as PeerError['code'], message: peer.message ?? 'Peer error', details: peer.details } };
  }
  return { error: { code: 'PEER_003', message: err instanceof Error ? err.message : String(err) } };
}
