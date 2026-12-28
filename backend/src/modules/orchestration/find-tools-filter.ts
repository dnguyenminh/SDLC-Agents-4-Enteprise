/**
 * Widened candidate search + ToolPolicyEnforcer filtering for `find_tools` (SA4E-483 / OI-02).
 * Prevents hidden or RBAC-denied tools from consuming `top_k` slots while keeping
 * ToolSearchService decoupled from RBAC and DB policy tables.
 */
import type { ToolSearchService } from './ToolSearchService.js';
import type { ToolPolicyStore } from '../../server/tool-policy/ToolPolicyStore.js';
import {
  enforceToolAccessAndPolicy,
  resolveServerId,
  type PermissionLookup,
} from '../../server/tool-policy/ToolPolicyEnforcer.js';

export interface VisibleToolSearchOptions {
  searchService: ToolSearchService;
  query: string;
  limit: number;
  threshold?: number;
  userId?: string;
  policyStore: ToolPolicyStore;
  getOwningServer?: (toolName: string) => string | undefined;
  getPermissions: PermissionLookup;
}

export async function searchVisibleTools(opts: VisibleToolSearchOptions): Promise<Array<Record<string, unknown>>> {
  const safeLimit = Math.max(1, Math.min(opts.limit || 5, 20));
  const candidateLimit = Math.min(Math.max(safeLimit * 3, 20), 60);
  const candidates = await opts.searchService.search(opts.query, candidateLimit, opts.threshold);

  const caller =
    opts.userId && opts.userId !== 'api-key-user'
      ? { userId: opts.userId, apiKey: false }
      : opts.userId === 'api-key-user'
        ? { userId: opts.userId, apiKey: true }
        : null;

  const visible: Array<Record<string, unknown>> = [];
  for (const cand of candidates) {
    if (visible.length >= safeLimit) break;
    const item = cand as unknown as Record<string, unknown>;
    const toolName = String(item.name ?? item.tool_name ?? '');
    if (!toolName) continue;
    const category = typeof item.category === 'string' ? item.category : undefined;
    const serverId = resolveServerId(toolName, category, opts.getOwningServer);

    const check = await enforceToolAccessAndPolicy(
      serverId,
      toolName,
      caller,
      opts.policyStore,
      opts.getPermissions,
    );
    if (!check.allowed) continue;
    visible.push({ ...item, serverId });
  }
  return visible;
}
