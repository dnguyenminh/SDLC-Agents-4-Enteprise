/**
 * SA4E-445 — task decomposition for peer workers.
 *
 * UAT (06:33): the coordinator forwarded the WHOLE task ("review the project to
 * find bugs") to every worker unchanged. Each worker is on a tiny 8960-token
 * window, so "review the entire project" cannot fit → every worker died with
 * exceed_context_size_error / TOKEN_HEADROOM and produced nothing.
 *
 * Fix: split the project into SMALL, non-overlapping code scopes (one per worker)
 * so each worker reviews a narrow area and completes within its window.
 *
 * SA4E-445 — this file is now a thin FACADE: the implementation was split into
 * cohesive modules so every file stays inside the repo standard
 * (≤200 lines/file, ≤20 lines/function). The public API is UNCHANGED — every
 * caller keeps importing from `delegation-scopes.js`.
 *
 * - delegation-scopes-types.ts    — the plan item type + the worker budget
 * - delegation-scopes-plan.ts     — the delegation plan (role + narrow scope)
 * - delegation-scopes-roots.ts    — the first-party code roots of a workspace
 * - delegation-scopes-split.ts    — the repeated splitting of too-big scopes
 * - delegation-scopes-decompose.ts — the workspace decomposition entry point
 */
export { MAX_DELEGATION_SCOPES } from './delegation-scopes-types.js';
export type { DelegationPlanItem } from './delegation-scopes-types.js';
export { buildDelegationPlan } from './delegation-scopes-plan.js';
export { decomposeScopes } from './delegation-scopes-decompose.js';
