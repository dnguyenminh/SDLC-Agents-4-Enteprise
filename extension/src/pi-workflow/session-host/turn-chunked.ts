/**
 * SA4E-445 A1 — the CHUNKED turn path (one model call per chunk + synthesis).
 *
 * Two defects are fixed here:
 *
 *  1. The tool calls of every chunk are collected. The path used to return a
 *     hard-coded `toolCalls: []`, so `filesCovered` stayed 0 for EVERY chunked
 *     worker and the retry brief re-read the same files.
 *  2. The synthesis pass NEVER overwrites the real report with its own prompt
 *     text. When the synthesis returns nothing, the REAL chunk answers are
 *     returned instead.
 *
 * A stopped turn (circuit breaker / abort) stops the chunk loop — no further
 * model call is started after the stop.
 */
import { DEFAULT_AUTO_CHUNK_CONFIG, chunkPrompt, synthesizeChunks } from '../../pi-agent/context-budget-auto-split.js';
import type { NormalizedToolCall } from '../types/executor.types.js';
import type { SessionTurnResult, TurnImage } from './types.js';

/** The output of ONE chunk turn (the text + the tools it really called). */
export interface ChunkTurnOutput {
  text: string;
  toolCalls: NormalizedToolCall[];
}

/** One chunk pump (the text + the tools it really called). */
export type ChunkRunner = (promptText: string, withImages?: boolean) => Promise<ChunkTurnOutput>;

/** True when the turn was stopped (circuit breaker / abort) between chunks. */
export type StopProbe = () => boolean;

/** Run every chunk and collect their tool calls + answers. */
async function runChunks(
  chunks: string[], runOnce: ChunkRunner, images: TurnImage[] | undefined, isStopped: StopProbe,
): Promise<{ parts: string[]; toolCalls: NormalizedToolCall[] }> {
  const parts: string[] = [];
  const toolCalls: NormalizedToolCall[] = [];
  for (let i = 0; i < chunks.length; i++) {
    if (isStopped()) break;
    const out = await runOnce(chunks[i], i === 0 && !!images);
    toolCalls.push(...out.toolCalls);
    parts.push(out.text);
  }
  return { parts, toolCalls };
}

/** The REAL answers of a chunked turn (the empty answers are dropped). */
function meaningfulParts(parts: string[]): string[] {
  return parts.filter((part) => (part ?? '').trim().length > 0);
}

/**
 * True when there is NOTHING to synthesize.
 *
 * SA4E-445 round 5 (live run `preuat-qwen16k-r2`, tab `ee20d4f6`): the chunk
 * answers of the coordinator's continuation were `[3122, ""]` ⇒ the extra
 * "Synthesize the following parts into a coherent final answer:" call re-sent
 * the FINISHED 3.122-char report as a prompt ⇒ the coordinator burned 4.659
 * reasoning chars and died `stop=length` with 0 text ⇒ the report was lost.
 * ONE chunk (or ONE real answer) has nothing to merge ⇒ the answer IS the
 * report and the extra model call is pure waste.
 */
function hasNothingToSynthesize(chunks: string[], parts: string[]): boolean {
  return chunks.length <= 1 || meaningfulParts(parts).length <= 1;
}

/** The chunked turn: chunks → synthesis, with the real answers as fallback. */
export async function runChunkedTurn(
  text: string,
  runOnce: ChunkRunner,
  recordHistoryGrowth: (turnText: string, replyText: string) => void,
  getFile: () => string | undefined,
  images?: TurnImage[],
  isStopped: StopProbe = () => false,
): Promise<SessionTurnResult> {
  const chunks = chunkPrompt(text, DEFAULT_AUTO_CHUNK_CONFIG.maxTokensPerChunk);
  const { parts, toolCalls } = await runChunks(chunks, runOnce, images, isStopped);
  const combined = synthesizeChunks(parts);
  if (isStopped()) return { text: parts.join('\n\n'), toolCalls, sessionFile: getFile() };
  // SA4E-445 round 5: no synthesis pass when there is nothing to merge.
  if (hasNothingToSynthesize(chunks, parts)) {
    const reply = meaningfulParts(parts).join('\n\n---\n\n');
    recordHistoryGrowth(text, reply);
    return { text: reply, toolCalls, sessionFile: getFile() };
  }
  const final = await runOnce(`Synthesize the following parts into a coherent final answer:\n${combined}`);
  toolCalls.push(...final.toolCalls);
  recordHistoryGrowth(combined, final.text);
  return { text: final.text || parts.join('\n\n'), toolCalls, sessionFile: getFile() };
}
