/**
 * SA4E-445 A1 — the NORMALIZED tool calls of one pumped turn.
 *
 * The chunked turn path must keep the tool calls of EVERY chunk: the worker
 * ledger (filesCovered), the evidence cursor and the retry brief are all fed
 * from them. The chunk path used to return `toolCalls: []`, so a chunked
 * worker reported "0 files covered" and the retry re-read everything.
 */
import type { NormalizedToolCall } from '../types/executor.types.js';

/** Map the raw collector tool calls onto the public shape (never throws). */
export function toNormalizedToolCalls(raw: unknown): NormalizedToolCall[] {
  const calls = Array.isArray(raw) ? (raw as NormalizedToolCall[]) : [];
  return calls.map((t) => ({
    id: String(t?.id),
    name: String(t?.name),
    arguments: (t?.arguments ?? {}) as Record<string, unknown>,
  }));
}
