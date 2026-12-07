/**
 * SA4E-445 AA4 — the tab-id RESOLUTION of the PeerRegistry.
 *
 * Extracted from registry.ts (the ≤200-line budget).
 *
 * LIVE EVIDENCE (session `67fda168`): the coordinator read `[tab:58031eb3]`
 * from the findings index and called `peer_send({ tabId: "58031eb3" })` seven
 * times — every call failed with `PEER_001` because the registry only matched
 * the FULL uuid.
 *
 * A prefix is only accepted when it is UNIQUE (two tabs sharing a prefix would
 * be ambiguous — the caller must use the full id).
 */

/** The shortest prefix the resolver accepts (the short ids are 8 chars). */
export const MIN_TAB_PREFIX_CHARS = 8;

/**
 * Resolve an EXACT tab id OR a unique >= 8-char prefix.
 *
 * @param keys - the registered tab ids.
 * @param idOrPrefix - the full id or the short id shown in the prompt.
 */
export function resolveTabId(keys: Iterable<string>, idOrPrefix: string): string | undefined {
  if (!idOrPrefix) return undefined;
  const all = [...keys];
  if (all.includes(idOrPrefix)) return idOrPrefix;
  if (idOrPrefix.length < MIN_TAB_PREFIX_CHARS) return undefined;
  const matches = all.filter((k) => k.startsWith(idOrPrefix));
  return matches.length === 1 ? matches[0] : undefined;
}
