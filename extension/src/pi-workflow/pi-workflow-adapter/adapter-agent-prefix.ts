/**
 * SA4E-445 #4 — the `/<role>-agent` prefix switch.
 *
 * If the message starts with `/<role>-agent`, the tab's active agent is
 * switched and the remaining prompt (prefix stripped) is returned. Returns
 * undefined when there is no such prefix or the switch fails (the original
 * text is kept).
 *
 * Split out of ./adapter-session-turns.ts so the adapter class stays inside
 * the repo standard (200 lines/file, 20 logical SLOC/function).
 */

/** The role id + the remaining prompt of an agent-switch prefix. */
interface AgentPrefixMatch {
  roleId: string;
  rest: string;
}

/** Match the `/<role>-agent` prefix (undefined when there is no prefix). */
function matchAgentPrefix(input: string): AgentPrefixMatch | undefined {
  const m = input.match(/^\/([a-z0-9-]+-agent)\b[ \t]*/i);
  if (!m || !m[1]) return undefined;
  return { roleId: m[1].toLowerCase(), rest: input.slice(m[0].length) };
}

/**
 * Switch the active agent when the message starts with `/<role>-agent` and
 * return the remaining prompt (prefix stripped). Best-effort — any failure
 * keeps the original text.
 */
export async function tryAgentSwitchPrefix(
  input: string,
  selectAgent: (agentId: string) => Promise<{ success: boolean }>,
): Promise<string | undefined> {
  const match = matchAgentPrefix(input);
  if (!match) return undefined;
  try {
    const res = await selectAgent(match.roleId);
    if (res.success) return match.rest;
  } catch {
    /* agent switch is best-effort — fall through */
  }
  return undefined;
}
