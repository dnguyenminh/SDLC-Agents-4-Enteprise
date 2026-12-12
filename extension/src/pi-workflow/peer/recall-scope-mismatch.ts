/**
 * SA4E-445 W7 — scope/role mismatch detection for worker_findings_recall.
 *
 * A query about `backend/src` must never be answered with an entry from
 * `e2e/src` (UAT 2026-11-28: the coordinator attributed an e2e finding to
 * backend/src and fabricated a bug). The check runs in 0 ms, before any KB
 * fetch, and returns a clear SCOPE MISMATCH message instead of the content.
 */
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

/** Known scopes and roles for mismatch detection. */
const KNOWN_SCOPES = ['backend/src', 'extension/src', 'e2e/src'] as const;
const KNOWN_ROLES = ['security-agent', 'dev-agent', 'qa-agent', 'sa-agent', 'ta-agent', 'ba-agent', 'devops-agent', 'ui-agent'] as const;

/** The label of one entry (identical to the recall entry's `label`). */
function labelOf(e: WorkerFindingIndexEntry): string {
  return `[#${e.kbId} ${e.scope} r${e.round}${e.verifier ? ' verdicts' : ''}]`;
}

/** SA4E-445 W7 — detect scope/role mismatch between query and entry. */
export function detectScopeMismatch(e: WorkerFindingIndexEntry, query: string): string | undefined {
  const q = (query ?? '').toLowerCase();
  const entryScope = (e.scope ?? '').toLowerCase();
  const entryRole = (e.role ?? '').toLowerCase();
  const askedScopes = KNOWN_SCOPES.filter((s) => q.includes(s));
  const askedRoles = KNOWN_ROLES.filter((r) => q.includes(r));
  if (askedScopes.length === 0 && askedRoles.length === 0) return undefined;
  if (askedScopes.some((s) => entryScope.includes(s))) return undefined;
  if (askedRoles.some((r) => entryRole.includes(r) || entryScope.includes(r))) return undefined;
  const entryRoot = KNOWN_SCOPES.find((s) => entryScope.includes(s))?.split('/')[0];
  if (entryRoot && new RegExp(`\\b${entryRoot}\\b`, 'i').test(q)) return undefined;
  return `${labelOf(e)} SCOPE MISMATCH: Your query asks about (${[...askedRoles, ...askedScopes].join(', ')}), but #${e.kbId} belongs to scope "${e.scope}" (role: ${e.role || 'worker'}). Do NOT attribute #${e.kbId} to another scope — pass the correct #id for that scope from the session findings index.`;
}