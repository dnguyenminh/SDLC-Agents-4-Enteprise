/**
 * SA4E-369 — SEC-01/C1 L3, D6 Option A: full ToolApprovalGate fail-closed for
 * peer-triggered turns. EVERY tool call inside a peer turn pends explicit
 * human approval (no read-only auto-approve, no autopilot); with no gate
 * handler wired the call is BLOCKED (fail-closed). User turns never reach the
 * gate — turnOrigin defaults to 'user' (AC8 regression boundary).
 *
 * SA4E-445 — this file is now a thin FACADE: the implementation was split into
 * cohesive modules so every file stays inside the repo standard
 * (≤200 lines/file, ≤20 lines/function). The public API is UNCHANGED — every
 * caller keeps importing from `approval.js`.
 *
 * - approval-read-only-tools.ts — the auto-approved read-only peer tools
 * - approval-handler.ts         — the fail-closed peer-turn approval handler
 * - approval-extension.ts       — the inline session extension (tool_call gate)
 */
export { READ_ONLY_PEER_TOOLS } from './approval-read-only-tools.js';
export { createPeerTurnApprovalHandler } from './approval-handler.js';
export { createPeerApprovalExtension } from './approval-extension.js';
