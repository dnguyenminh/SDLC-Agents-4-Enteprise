/**
 * Shared result helpers of the peer tools (extracted from tools.ts so peer-send-execute.ts can reuse them).
 */
import type { PeerError, PeerErrorEnvelope } from './types.js';

/** MCP-style text result: JSON in `content`, structured copy in `details`. */
export function textResult(result: unknown): unknown {
  return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], details: result };
}

/** Wraps bus rejections into the pi-a2a error envelope (D4 §3.5). */
export function envelopeOf(err: unknown): PeerErrorEnvelope {
  const peer = err as Partial<PeerError>;
  if (peer && typeof peer.code === 'string' && peer.code.startsWith('PEER_')) {
    return { error: { code: peer.code as PeerError['code'], message: peer.message ?? 'Peer error', details: peer.details } };
  }
  return { error: { code: 'PEER_003', message: err instanceof Error ? err.message : String(err) } };
}
