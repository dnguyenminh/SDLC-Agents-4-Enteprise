/**
 * SA4E-445 — the draw.io sequence diagram of the delegation plan.
 */
import type { DelegationPlanItem } from './delegation-scopes.js';
import { clipPlanText } from './delegation-plan-diagram-text.js';
import { KB_FILL, ROLE_FILL, SYNTH_FILL, TASK_FILL, makeEdge, makeVertex, wrapGraph } from './delegation-plan-diagram-xml.js';

/** One lifeline (actor) of the delegation sequence diagram. */
interface SequenceActor {
  id: string;
  label: string;
  x: number;
  fill: string;
}

/** One numbered message of the delegation sequence diagram. */
interface SequenceStep {
  from: string;
  to: string;
  label: string;
}

/** Build a draw.io sequence diagram for Coordinator -> Worker -> Temp KB -> Cross-Validation. */
export function buildSequenceDiagram(plan: readonly DelegationPlanItem[], task: string): string {
  const cells: string[] = [];
  let seq = 100;
  for (const a of sequenceActors(plan)) {
    cells.push(makeVertex(a.id, a.label, a.x, 40, 150, 50, `rounded=1;whiteSpace=wrap;html=1;${a.fill}`));
  }
  for (const s of sequenceSteps(task)) {
    cells.push(makeEdge(`seq_${seq++}`, s.from, s.to, s.label));
  }
  return wrapGraph(cells);
}

/** The four lifelines of the delegation sequence diagram. */
function sequenceActors(plan: readonly DelegationPlanItem[]): SequenceActor[] {
  return [
    { id: 'actor_coord', label: 'Coordinator\n(Main Context)', x: 40, fill: TASK_FILL },
    { id: 'actor_worker', label: `Workers (${plan.length})\n(Active Context)`, x: 220, fill: ROLE_FILL },
    { id: 'actor_comp', label: 'Context Compactor\n(Thinking + Eviction)', x: 400, fill: SYNTH_FILL },
    { id: 'actor_kb', label: 'Session Temp KB\n(Offloaded Store)', x: 580, fill: KB_FILL },
  ];
}

/** The numbered messages of the delegation sequence diagram. */
function sequenceSteps(task: string): SequenceStep[] {
  return [
    { from: 'actor_coord', to: 'actor_worker', label: `1. Dispatch: ${clipPlanText(task, 40)}` },
    { from: 'actor_worker', to: 'actor_comp', label: '2. Thinking + Tool Results (>75% budget)' },
    { from: 'actor_comp', to: 'actor_kb', label: '3. Offload Raw Thinking & Evicted Output' },
    { from: 'actor_comp', to: 'actor_worker', label: '4. Inject Compact Key-Points Digest' },
    { from: 'actor_worker', to: 'actor_kb', label: '5. Cross-Validate Main Context vs Temp KB' },
    { from: 'actor_worker', to: 'actor_coord', label: '6. Return Verified Findings & Purge Temp KB' },
  ];
}
