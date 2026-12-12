/**
 * SA4E-445 P0 — read-only peer tools are AUTO-APPROVED at peer turns.
 * They never mutate anything and have no human to approve them — routing them
 * through the fail-closed gate caused a 30s timeout that KILLED the
 * coordinator's turn right after the worker summary arrived (UAT 09:26).
 *
 * SA4E-445 U3 (UAT 2026-11-28): the set only listed FOUR tools, so the
 * coordinator's `read` at msg[237] hung 4 min 16 s waiting for a human and
 * msg[239] hung forever (`PEER_APPROVAL_TIMEOUT_MS = 0`). Every tool that
 * cannot mutate the workspace belongs here — a read-only tool can never
 * damage anything, so it must never wait for an approval nobody is there to
 * give.
 */
export const READ_ONLY_PEER_TOOLS: ReadonlySet<string> = new Set([
  // peer coordination (no side effects on the workspace)
  'peer_list', 'peer_status', 'peer_wait', 'peer_agents', 'worker_findings_recall',
  // SA4E-445 (12-Factor F7): ask_human only emits a `peer:progress` notification
  // and returns `waiting_for_human`. Gating it behind an approval would mean the
  // model needs a human's permission before it may ASK that human a question —
  // and on a peer turn nobody is there to give it, so the turn would time out.
  'ask_human',
  'context_recall',
  // workspace inspection
  'get_workspace_info', 'get_repo_map', 'get_file_skeleton', 'get_curated_context',
  // SA4E-445 v2.11: 3-tier module context pipeline — read-only by construction
  // (locate + graph + KB cards). Without this entry the coordinator's call
  // would hit the fail-closed gate and hang until the approval timeout.
  'get_module_context',
  // read / search (the tools the coordinator really called while hung)
  'read', 'read_code_block', 'read_method', 'ls', 'find', 'grep',
  'code_search', 'search_symbols', 'query_call_graph', 'mem_search',
]);
