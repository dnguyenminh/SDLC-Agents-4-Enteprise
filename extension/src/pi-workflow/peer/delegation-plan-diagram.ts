/**
 * SA4E-445 — delegation plan activity & sequence diagrams (draw.io XML + worker plan).
 *
 * The coordinator and workers must PLAN first — show Activity and Sequence flows
 * describing the work, context compaction into Temp KB, and cross-validation
 * with the main context before producing the final report.
 *
 * SA4E-445 — this file is now a thin FACADE: the implementation was split into
 * cohesive modules so every file stays inside the repo standard
 * (≤200 lines/file, ≤20 lines/function). The public API is UNCHANGED — every
 * caller keeps importing from `delegation-plan-diagram.js`.
 *
 * - delegation-plan-diagram-xml.ts        — the draw.io XML primitives
 * - delegation-plan-diagram-text.ts       — the plan-text clipping
 * - delegation-plan-diagram-activity.ts   — the activity diagram
 * - delegation-plan-diagram-sequence.ts   — the sequence diagram
 * - delegation-plan-diagram-worker-plan.ts — the worker-tab execution plan
 */
export { clipPlanText } from './delegation-plan-diagram-text.js';
export { buildActivityDiagram } from './delegation-plan-diagram-activity.js';
export { buildSequenceDiagram } from './delegation-plan-diagram-sequence.js';
export { buildWorkerActivitySequencePlan } from './delegation-plan-diagram-worker-plan.js';
