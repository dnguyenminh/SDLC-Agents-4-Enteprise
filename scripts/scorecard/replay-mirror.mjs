// SA4E-445 — Contract C: MIRROR data của các registry/guard TS (scorecard chạy
// 100% offline, không import TS được — nên các danh sách/số dưới đây là
// MIRROR của mã nguồn TS). SUITE `session-replay-invariants.test.ts` sync-check
// từng mục với registry TS — đổi registry mà không đổi mirror ⇒ test đỏ.
//
// Mirror của:
//   - extension/src/pi-workflow/session-host/tool-capability-registry.ts
//     (READ_ONLY_TOOLS / SANDBOX_GATED_TOOLS)
//   - extension/src/pi-workflow/session-host/denial-message.ts (NEXT_STEP_MARKER)
//   - extension/src/pi-workflow/session-host/repetitive-guard-observers.ts (REPEAT_HARD_STOP)
//   - extension/src/pi-workflow/pi-workflow-adapter/disk-cross-check-extract.ts
//     (FUTURE_INTENT_RE + extractFileLineClaims)
//
// Format mirror arrays: MỘT DÒNG, single-quoted strings (sync-check scan nguồn theo format này).

/** Mirror: tools declared 'read-only' in the TS capability registry. */
export const READ_ONLY_TOOLS = ['read', 'read_code_block', 'read_method', 'ls', 'grep', 'find', 'code_search', 'get_curated_context', 'get_file_skeleton', 'get_module_context', 'get_repo_map', 'get_workspace_info', 'get_symbols', 'search_symbols', 'mem_search', 'mem_generate', 'kb_search', 'worker_findings_recall', 'context_recall', 'peer_list', 'peer_agents', 'peer_status', 'peer_wait', 'peer_cancel', 'peer_send', 'find_tools', 'agent_runs', 'agent_state', 'ask_human', 'submit_finding', 'audit_loc'];

/** Mirror: tools declared 'sandbox-gated' (allowed read-only, approval-gated). */
export const SANDBOX_GATED_TOOLS = ['sandbox_exec'];

/** Mirror: NEXT_STEP_MARKER of session-host/denial-message.ts. */
export const NEXT_STEP_MARKER = 'Next:';

/** Mirror: REPEAT_HARD_STOP of session-host/repetitive-guard-observers.ts. */
export const REPEAT_HARD_STOP = 5;

/** Mirror: FUTURE_INTENT_RE of disk-cross-check-extract.ts (plan-item guard). */
const FUTURE_INTENT_RE = /(?:will\s+(?:create|add|write|generate|make|produce|introduce|implement|split|extract|move|rename|remove|delete)(?:\s+(?:a|an|the|new|file|module|component|script|entry|point|doc|docs|test))*|s\u1ebd\s+(?:t\u1ea1o|th\u00eam|vi\u1ebft)|t\u1ea1o\s+m\u1edbi|plan(?:s|ned)?\s+to\s+(?:create|add|write)|(?:planned|proposed|future)\s+(?:new\s+)?(?:files?|modules?|components?|scripts?)|new\s+(?:files?|modules?|components?)\s*:|plan\s*:|##\s*(?:plan|planned|future|proposed|new files?|new modules?|new components?|new scripts?).*|proposed\s+(?:new\s+)?(?:file|module|component)|to\s+be\s+(?:created|added|written)|next\s+step\s*:?|s\u1ebd\s+vi\u1ebft\s+m\u1edbi)[^\w]*$/i;

function isFuturePlanContext(text, index) {
  const prefix = text.slice(Math.max(0, index - 80), index);
  if (FUTURE_INTENT_RE.test(prefix)) return true;
  const lines = prefix.split('\n');
  for (let i = Math.max(0, lines.length - 4); i < lines.length; i++) {
    if (FUTURE_INTENT_RE.test(lines[i].trim())) return true;
  }
  return false;
}

/** Mirror: extractFileLineClaims of disk-cross-check-extract.ts (plan guard included). */
export function extractFileLineClaims(text) {
  const claims = [];
  const ext = '(?:ts|js|json|md|py|java|kt|go|rs|cs|php|rb|swift|cpp|c|h|hpp|css|scss|html|xml|yaml|yml|toml|ini|cfg|conf|txt|sql|sh|bat|ps1|dockerfile|gradle|maven|pom|lock)';
  for (const m of text.matchAll(new RegExp(`([a-zA-Z0-9_.\\-/\\\\]+\\.${ext}):(\\d+)`, 'g'))) {
    if (m.index !== undefined && !isFuturePlanContext(text, m.index)) claims.push({ filePath: m[1], line: parseInt(m[2], 10) });
  }
  for (const m of text.matchAll(new RegExp(`([a-zA-Z0-9_.\\-/\\\\]+\\.${ext})\\s*[\\(\\-]\\s*(\\d+)\\s*lines?`, 'gi'))) {
    if (m.index !== undefined && !isFuturePlanContext(text, m.index)) claims.push({ filePath: m[1], claimedLines: parseInt(m[2], 10) });
  }
  return claims;
}

/** Parse a .jsonl fixture (bỏ dòng hỏng — cùng cách xử lý với transcript thật). */
export function parseFixture(text) {
  const recs = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { recs.push(JSON.parse(line)); } catch { /* truncated line — skip */ }
  }
  const meta = recs.find((r) => r.type === 'replay-meta') ?? {};
  const calls = new Map(); // toolCallId → {name, args}
  const results = new Map(); // toolCallId → {toolName, isError, text}
  let lastAssistantText = '';
  for (const r of recs) {
    if (r.type !== 'message') continue;
    const msg = r.message ?? {};
    for (const b of msg.content ?? []) {
      if (b && b.type === 'toolCall' && b.name) calls.set(b.id, { name: b.name, args: b.arguments });
      if (b && typeof b.text === 'string' && msg.role === 'assistant') lastAssistantText += b.text;
    }
    if (msg.role === 'toolResult') {
      const text = (msg.content ?? []).map((c) => (c && typeof c.text === 'string' ? c.text : '')).join('\n');
      results.set(msg.toolCallId, { toolName: msg.toolName, isError: msg.isError === true, text });
    }
  }
  return { meta, calls, results, lastAssistantText };
}
