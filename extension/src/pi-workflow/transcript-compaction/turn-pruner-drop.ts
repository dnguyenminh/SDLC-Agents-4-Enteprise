/**
 * SA4E-445 BB1 — the DROP POLICY of the transcript pruner.
 *
 * LIVE EVIDENCE (session `75098fd8`, 2026-11-30): `dropOlderTurns` deleted
 * `turns[0]` FIRST — the turn that carries the `[AUTO-DELEGATION]` plan of the
 * coordinator and the task brief of a worker. The coordinator's input token
 * count fell from 6.656 to 396 and the worker's forced turn to 79 tokens:
 * both forgot the task and started inventing file paths.
 *
 * THE POLICY (BB1):
 *   1. the assistant/tool units go first (they carry the bulk);
 *   2. the OLDEST MIDDLE turns go next (`1 .. N-2`) — NEVER `0` (the anchor)
 *      and NEVER the last turn (the current answer);
 *   3. the anchor is COMPACTED, never deleted (see turn-pruner-anchor.ts).
 */
import type { TaggedUnit } from './turn-pruner-types.js';

/** The total tokens of the turns. */
export function sumTurns(turns: ReadonlyArray<ReadonlyArray<TaggedUnit>>): number {
  let total = 0;
  for (const turn of turns) for (const u of turn) total += u.tokens;
  return total;
}

/**
 * SA4E-445 BB1 — drop the OLDEST MIDDLE turns.
 *
 * `turns[0]` carries the task identity (`[AUTO-DELEGATION]` / the worker
 * brief) and the LAST turn carries the current answer: BOTH are pinned.
 */
export function dropOlderTurns(turns: TaggedUnit[][], target: number, respectSoft: boolean): number {
  let pruned = 0;
  while (turns.length > 1 && sumTurns(turns) > target) {
    const idx = turns.findIndex((t, i) => i > 0 && i < turns.length - 1 && (!respectSoft || !t.some((u) => u.softProtected)) && !t.some((u) => u.digestProtected));
    if (idx === -1) break;
    pruned += turns.splice(idx, 1)[0].reduce((s, u) => s + u.messages.length, 0);
  }
  return pruned;
}

/**
 * SA4E-445 BB1 — the next droppable assistant/tool unit.
 *
 * The ANCHOR turn (index 0) may lose its ONLY assistant unit: the task
 * identity wins over the old narration (the unit is what carried the bulk).
 * Every other turn keeps its last assistant unit (the answer of the turn).
 */
export function findDroppableMiddleUnit(turns: TaggedUnit[][], respectSoft: boolean): [number, number] | null {
  for (let tIdx = 0; tIdx < turns.length; tIdx++) {
    const turn = turns[tIdx];
    const nonUserIndices = turn.map((u, i) => (u.isUser ? -1 : i)).filter((i) => i >= 0);
    if (nonUserIndices.length === 0) continue;
    const isLastTurn = tIdx === turns.length - 1;
    const isAnchorTurn = tIdx === 0;
    const mayDropOnly = isAnchorTurn && nonUserIndices.length === 1;
    if (nonUserIndices.length <= 1 && !mayDropOnly) continue;
    const lastNonUser = nonUserIndices[nonUserIndices.length - 1];
    for (const uIdx of nonUserIndices) {
      if (isLastTurn && uIdx === lastNonUser) continue;
      if ((respectSoft && turn[uIdx].softProtected) || turn[uIdx].digestProtected) continue;
      return [tIdx, uIdx];
    }
  }
  return null;
}

/** Drop the assistant/tool units until the turns fit the target. */
export function dropMiddleUnits(turns: TaggedUnit[][], target: number, respectSoft: boolean): number {
  let pruned = 0;
  while (sumTurns(turns) > target) {
    const hit = findDroppableMiddleUnit(turns, respectSoft);
    if (!hit) break;
    const [tIdx, uIdx] = hit;
    pruned += turns[tIdx].splice(uIdx, 1)[0].messages.length;
  }
  return pruned;
}
