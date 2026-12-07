// SA4E-445 — the KB READ probe of the Real-LLM E2E preflight.
//
// WHY a real entry: probing `mem_get` with the id 0 only proves that the
// router DISPATCHES the tool — it does NOT prove that the KB read path works.
// The probe now searches a REAL entry and reads THAT one back.
import { mcpCall } from './live-e2e-config.mjs';

/** The id of the first entry of a `mem_search` payload (null when there is none). */
export function entryIdOf(text) {
  const m = /\bID:\s*(\d+)/.exec(text) ?? /"id"\s*:\s*(\d+)/.exec(text) ?? /\[#(\d+)/.exec(text);
  return m ? Number(m[1]) : null;
}

/** The id of a REAL KB entry (`mem_search` ⇒ the id to read back). */
async function firstKbEntryId(url) {
  for (const query of ['password', 'workflow', 'memory']) {
    const res = await mcpCall(url, 'tools/call', { name: 'mem_search', arguments: { query, limit: 2 } });
    const text = (res?.result?.content ?? []).map((c) => c?.text ?? '').join(' ');
    const id = entryIdOf(text);
    if (id !== null) return id;
  }
  throw new Error('MCP mem_search returned NO readable entry — the mem_get read path cannot be verified');
}

/** Condition 3 — `mem_get` must be CALLABLE *and* read a REAL entry. */
export async function assertMemGet(url) {
  const id = await firstKbEntryId(url);
  const res = await mcpCall(url, 'tools/call', { name: 'mem_get', arguments: { id } });
  const text = (res?.result?.content ?? []).map((c) => c?.text ?? '').join(' ');
  if (res?.error || /unknown tool/i.test(text)) {
    throw new Error(`MCP tool 'mem_get' is not callable: ${String(text).slice(0, 160)}`);
  }
  if (!text.trim()) throw new Error(`MCP tool 'mem_get' returned an EMPTY body for the real entry id=${id}`);
  return id;
}
