/**
 * verified-findings-store.ts — Phase 2 of B1: store verified findings in KB with session isolation.
 *
 * A verified finding is stored as a `VERIFIED_FINDING` entry whose `source` is
 * `verified-findings/<sessionId>/`. That single convention gives all three
 * required behaviours by reusing the Phase 1 mechanics (no new storage):
 *   - List-by-session: `engine.findFiltered` + `SearchFilters.sourcePrefix`
 *     (SQL prefix match, LIKE-wildcard escaped — same code path as mem_search).
 *   - Isolation: the trailing `/` in the prefix means `ses-1` never matches
 *     `ses-10` (sibling sessions cannot see each other's findings).
 *   - Cleanup: list under the session prefix, delete each via `mem_crud` delete
 *     (keeps the existing ownership validation + audit trail).
 */
import type { MemoryEngine } from './engine/core.js';
import type { KnowledgeEntry, ScopeContext } from './models.js';
import { handleIngest } from './dispatchers/crud-ingest.js';
import { handleCrud } from './dispatchers/crud-actions.js';

/** KB type for verified findings (distinct from raw WORKER_FINDING evidence). */
export const VERIFIED_FINDING_TYPE = 'VERIFIED_FINDING';

/** Upper bound for the cleanup list — one session will never exceed this. */
const CLEANUP_LIST_LIMIT = 1000;

/**
 * Canonical source prefix for one session's verified findings — the isolation key.
 * The trailing slash is what prevents `ses-1` from matching `ses-10`.
 */
export function verifiedFindingsSource(sessionId: string): string {
  return `verified-findings/${sessionId}/`;
}

/**
 * Per-finding source under the session prefix. knowledge_entries enforces
 * UNIQUE (source, project_id) (idx_ke_source_project_unique) and engine.insert
 * UPSERTS on it — storing every finding with the bare session prefix would
 * silently overwrite the previous one. Each finding therefore gets
 * `verified-findings/<sessionId>/<key>`: the session prefix still scopes it,
 * and a stable key (payload id) makes re-stores idempotent updates.
 */
function findingSourceKey(findings: unknown): string {
  const f = findings && typeof findings === 'object' ? (findings as Record<string, unknown>) : null;
  const candidate = f ? (f.id ?? f.finding_id) : undefined;
  if (typeof candidate === 'string' && candidate.trim()) return candidate.trim().replace(/[\s/\\]+/g, '-');
  if (typeof candidate === 'number' && Number.isFinite(candidate)) return String(candidate);
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Store verified findings for one chat session as a single KB entry.
 *
 * @param engine   MemoryEngine instance
 * @param scopeCtx caller context (project isolation); omit only in tests
 * @param sessionId chat session the findings belong to
 * @param findings any JSON-serializable findings payload
 * @returns the created KnowledgeEntry id
 * @throws when the ingest response does not report an id
 */
export async function storeVerifiedFindings(
  engine: MemoryEngine,
  scopeCtx: ScopeContext | undefined,
  sessionId: string,
  findings: unknown,
): Promise<number> {
  const response = await handleIngest(engine, scopeCtx, undefined, {
    content: JSON.stringify(findings, null, 2),
    type: VERIFIED_FINDING_TYPE,
    summary: `Verified findings for session ${sessionId}`,
    // THE isolation fix: without a session-scoped source the entry is anonymous
    // and list/cleanup below could never scope it to this session.
    source: `${verifiedFindingsSource(sessionId)}${findingSourceKey(findings)}`,
    tags: `verified-findings,${sessionId}`,
  });
  const match = response.match(/id=(\d+)/);
  if (!match) throw new Error(`storeVerifiedFindings: ingest failed — ${response}`);
  return parseInt(match[1], 10);
}

/**
 * List the verified findings of one session, newest first.
 * Delegates to `findFiltered` — the exact Phase 1 source-prefix mechanism.
 */
export async function listVerifiedFindingsForSession(
  engine: MemoryEngine,
  scopeCtx: ScopeContext | undefined,
  sessionId: string,
  limit = 20,
): Promise<KnowledgeEntry[]> {
  return engine.findFiltered(undefined, VERIFIED_FINDING_TYPE, limit, scopeCtx, {
    sourcePrefix: verifiedFindingsSource(sessionId),
  });
}

/**
 * Delete ALL verified findings of one session (session cleanup).
 * Only entries under the session's source prefix are touched; findings of
 * other sessions are never at risk. Reuses mem_crud delete semantics.
 *
 * @returns number of entries actually deleted
 */
export async function deleteVerifiedFindingsForSession(
  engine: MemoryEngine,
  scopeCtx: ScopeContext | undefined,
  sessionId: string,
): Promise<number> {
  const entries = await listVerifiedFindingsForSession(engine, scopeCtx, sessionId, CLEANUP_LIST_LIMIT);
  let deleted = 0;
  for (const entry of entries) {
    const result = await handleCrud(engine, scopeCtx, { action: 'delete', id: entry.id });
    if (result === `Deleted #${entry.id}`) deleted++;
  }
  return deleted;
}
