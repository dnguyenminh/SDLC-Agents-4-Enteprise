/**
 * SA4E-445 — token estimation + scope splitting for peer workers.
 *
 * P2 of the delegation architecture: before delegating, ESTIMATE each scope's
 * token cost. If a scope is too big for the worker window (8960), SPLIT it into
 * smaller sub-scopes so no worker is ever handed an impossible task.
 *
 * SA4E-445 — this file is now a thin FACADE: the implementation was split into
 * cohesive modules so every file stays inside the repo standard
 * (≤200 lines/file, ≤20 lines/function). The public API is UNCHANGED — every
 * caller keeps importing from `delegation-estimate.js`.
 *
 * - delegation-estimate-constants.ts — the worker-window budget constants
 * - delegation-estimate-files.ts   — the bounded code-file listing
 * - delegation-estimate-tokens.ts   — the scope token estimation
 * - delegation-estimate-split.ts    — the scope splitting (subdir → file → lines)
 */
export { listCodeFiles } from './delegation-estimate-files.js';
export { estimateScopeTokens, isScopeTooBig, isTaskTooBig } from './delegation-estimate-tokens.js';
export { splitScope } from './delegation-estimate-split.js';
