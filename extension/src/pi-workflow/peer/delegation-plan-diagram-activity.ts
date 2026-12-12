/**
 * SA4E-445 — the draw.io activity diagram of the delegation plan.
 */
import type { DelegationPlanItem } from './delegation-scopes.js';
import { clipPlanText } from './delegation-plan-diagram-text.js';
import { KB_FILL, ROLE_FILL, SYNTH_FILL, TASK_FILL, makeEdge, makeVertex, wrapGraph } from './delegation-plan-diagram-xml.js';

/** Mutable id counter shared by the cells of one diagram. */
interface SeqCounter {
  value: number;
}

/** A box factory that appends a vertex to `cells` and returns its id. */
type BoxFactory = (val: string, x: number, y: number, w: number, h: number, fill: string) => string;

/** Box factory bound to the cell list and the id counter. */
function makeBoxer(cells: string[], seq: SeqCounter): BoxFactory {
  return (val, x, y, w, h, fill) => {
    const cid = `n${seq.value++}`;
    cells.push(makeVertex(cid, val, x, y, w, h, `rounded=1;whiteSpace=wrap;html=1;${fill}`));
    return cid;
  };
}

/** Build a draw.io activity diagram for the delegation plan. */
export function buildActivityDiagram(plan: readonly DelegationPlanItem[], task: string): string {
  const cells: string[] = [];
  const seq: SeqCounter = { value: 10 };
  const box = makeBoxer(cells, seq);
  const startId = `s${seq.value++}`;
  cells.push(makeVertex(startId, '', 220, 20, 30, 30, 'ellipse;fillColor=#000000;strokeColor=#000000;'));
  const taskId = box(`Task: ${clipPlanText(task, 70)}`, 120, 80, 240, 60, TASK_FILL);
  cells.push(makeEdge(`e${seq.value++}`, startId, taskId));
  const last = appendReviews(cells, seq, box, plan, taskId);
  appendSynthesis(cells, seq, box, last, plan.length);
  return wrapGraph(cells);
}

/** Append the per-scope review chain and return the last role id. */
function appendReviews(
  cells: string[],
  seq: SeqCounter,
  box: BoxFactory,
  plan: readonly DelegationPlanItem[],
  first: string,
): string {
  let prev = first;
  plan.forEach((item, i) => {
    const y = 170 + i * 90;
    const subId = box(`Review: ${item.scope}`, 40, y, 200, 60, TASK_FILL);
    const roleId = box(item.role, 300, y, 160, 60, ROLE_FILL);
    cells.push(makeEdge(`e${seq.value++}`, prev, subId), makeEdge(`e${seq.value++}`, subId, roleId));
    prev = roleId;
  });
  return prev;
}

/** Append the KB compaction / synthesis tail of the activity diagram. */
function appendSynthesis(
  cells: string[],
  seq: SeqCounter,
  box: BoxFactory,
  prev: string,
  planLength: number,
): void {
  const kbY = 170 + planLength * 90;
  const kbId = box('Compact Context & Offload to Temp KB', 120, kbY, 240, 60, KB_FILL);
  const synthId = box('Cross-Validate with Temp KB & Synthesize findings', 120, kbY + 90, 240, 60, SYNTH_FILL);
  const endId = `e${seq.value++}`;
  cells.push(makeVertex(endId, '', 220, kbY + 180, 30, 30, 'ellipse;fillColor=none;strokeColor=#000000;strokeWidth=2;'));
  cells.push(makeEdge(`e${seq.value++}`, prev, kbId), makeEdge(`e${seq.value++}`, kbId, synthId), makeEdge(`e${seq.value++}`, synthId, endId));
}
