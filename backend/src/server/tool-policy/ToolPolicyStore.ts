/**
 * Persistent MCP tool policy store with idempotent DDL bootstrap,
 * collision-free 30s TTL cache (SEC-483-09), and write-through invalidation (SA4E-483).
 */
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import {
  DEFAULT_READ_DATA_TOOLS,
  type EffectiveToolPolicy,
  type ToolApprovalPolicy,
  type ToolOutputMasking,
  type ToolPolicyPatch,
  type ToolVisibility,
} from './tool-policy-types.js';

const CACHE_TTL_MS = 30_000;
const SELECT_COLS = 'server_id, tool_name, visibility, output_masking, require_approval, updated_by, updated_at';

interface PolicyRow {
  server_id: string;
  tool_name: string;
  visibility: string;
  output_masking: string;
  require_approval: string;
  updated_by: string | null;
  updated_at: string | Date;
}

interface CacheEntry { policy: EffectiveToolPolicy; expiresAt: number; }

const CREATE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS mcp_tool_policies (
  server_id        TEXT NOT NULL,
  tool_name        TEXT NOT NULL,
  visibility       TEXT NOT NULL DEFAULT 'visible',
  output_masking   TEXT NOT NULL DEFAULT 'none',
  require_approval TEXT NOT NULL DEFAULT 'default',
  updated_by       TEXT,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (server_id, tool_name)
)`;

const UPSERT_SQL = `INSERT INTO mcp_tool_policies
  (server_id, tool_name, visibility, output_masking, require_approval, updated_by, updated_at)
VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
ON CONFLICT(server_id, tool_name) DO UPDATE SET
  visibility = EXCLUDED.visibility, output_masking = EXCLUDED.output_masking,
  require_approval = EXCLUDED.require_approval, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`;

/** SEC-483-09: collision-free composite cache key. */
const cacheKey = (serverId: string, toolName: string): string => JSON.stringify([serverId, toolName]);

function defaultPolicy(serverId: string, toolName: string): EffectiveToolPolicy {
  return {
    serverId, toolName, visibility: 'visible',
    outputMasking: DEFAULT_READ_DATA_TOOLS.has(toolName) ? 'pii-secrets' : 'none',
    requireApproval: 'default', updatedBy: null, updatedAt: '', isDefault: true,
  };
}

function rowToPolicy(row: PolicyRow): EffectiveToolPolicy {
  const updatedAt = row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at ?? '');
  return {
    serverId: String(row.server_id),
    toolName: String(row.tool_name),
    visibility: (row.visibility === 'hidden' ? 'hidden' : 'visible') as ToolVisibility,
    outputMasking: (row.output_masking === 'strict' || row.output_masking === 'pii-secrets' ? row.output_masking : 'none') as ToolOutputMasking,
    requireApproval: (row.require_approval === 'always' ? 'always' : 'default') as ToolApprovalPolicy,
    updatedBy: row.updated_by ?? null,
    updatedAt,
    isDefault: false,
  };
}

export async function bootstrapToolPolicyTable(adapter: DatabaseAdapter): Promise<void> {
  await adapter.runAsync(CREATE_TABLE_SQL, []);
}

export class ToolPolicyStore {
  private adapter: DatabaseAdapter | null;
  private readonly memory = new Map<string, EffectiveToolPolicy>();
  private readonly cache = new Map<string, CacheEntry>();
  private schemaPromise: Promise<void> | null = null;
  private readonly ttlMs: number;
  private readonly nowFn: () => number;

  constructor(adapter?: DatabaseAdapter | null, opts?: { ttlMs?: number; now?: () => number }) {
    this.adapter = adapter ?? null;
    this.ttlMs = opts?.ttlMs ?? CACHE_TTL_MS;
    this.nowFn = opts?.now ?? (() => Date.now());
  }

  hasAdapter(): boolean { return this.adapter !== null; }

  /** Attach a persistent adapter to an initially RAM-only store (NEW-483-01). */
  attachAdapter(adapter: DatabaseAdapter): void {
    if (this.adapter === adapter) return;
    this.adapter = adapter;
    this.schemaPromise = null;
    this.cache.clear();
  }

  async ensureSchema(): Promise<void> {
    if (!this.adapter) return;
    if (!this.schemaPromise) {
      this.schemaPromise = bootstrapToolPolicyTable(this.adapter).catch((err) => {
        this.schemaPromise = null;
        throw err;
      });
    }
    return this.schemaPromise;
  }

  invalidateCache(serverId?: string, toolName?: string): void {
    if (serverId !== undefined && toolName !== undefined) this.cache.delete(cacheKey(serverId, toolName));
    else this.cache.clear();
  }

  async getEffectivePolicy(serverId: string, toolName: string): Promise<EffectiveToolPolicy> {
    const key = cacheKey(serverId, toolName);
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.nowFn()) return cached.policy;

    let policy: EffectiveToolPolicy;
    if (!this.adapter) {
      policy = this.memory.get(key) ?? defaultPolicy(serverId, toolName);
    } else {
      await this.ensureSchema();
      const row = await this.adapter.getAsync<PolicyRow>(
        `SELECT ${SELECT_COLS} FROM mcp_tool_policies WHERE server_id = ? AND tool_name = ?`,
        [serverId, toolName],
      );
      policy = row ? rowToPolicy(row) : defaultPolicy(serverId, toolName);
    }
    this.cache.set(key, { policy, expiresAt: this.nowFn() + this.ttlMs });
    return policy;
  }

  async listPoliciesForServer(serverId: string): Promise<Map<string, EffectiveToolPolicy>> {
    const map = new Map<string, EffectiveToolPolicy>();
    if (!this.adapter) {
      for (const p of this.memory.values()) if (p.serverId === serverId) map.set(p.toolName, p);
      return map;
    }
    await this.ensureSchema();
    const rows = await this.adapter.allAsync<PolicyRow>(
      `SELECT ${SELECT_COLS} FROM mcp_tool_policies WHERE server_id = ?`, [serverId],
    );
    for (const row of rows) {
      const p = rowToPolicy(row);
      map.set(p.toolName, p);
      this.cache.set(cacheKey(p.serverId, p.toolName), { policy: p, expiresAt: this.nowFn() + this.ttlMs });
    }
    return map;
  }

  async upsertPolicy(
    serverId: string, toolName: string, patch: ToolPolicyPatch, updatedBy: string | null,
  ): Promise<EffectiveToolPolicy> {
    const current = await this.getEffectivePolicy(serverId, toolName);
    const next: EffectiveToolPolicy = {
      serverId, toolName,
      visibility: patch.visibility ?? current.visibility,
      outputMasking: patch.outputMasking ?? current.outputMasking,
      requireApproval: patch.requireApproval ?? current.requireApproval,
      updatedBy, updatedAt: new Date(this.nowFn()).toISOString(), isDefault: false,
    };
    if (!this.adapter) {
      this.memory.set(cacheKey(serverId, toolName), next);
    } else {
      await this.ensureSchema();
      await this.adapter.runAsync(UPSERT_SQL, [
        next.serverId, next.toolName, next.visibility, next.outputMasking, next.requireApproval, next.updatedBy,
      ]);
    }
    this.invalidateCache(serverId, toolName);
    return next;
  }

  async resetPolicy(serverId: string, toolName: string): Promise<void> {
    if (!this.adapter) this.memory.delete(cacheKey(serverId, toolName));
    else {
      await this.ensureSchema();
      await this.adapter.runAsync('DELETE FROM mcp_tool_policies WHERE server_id = ? AND tool_name = ?', [serverId, toolName]);
    }
    this.invalidateCache(serverId, toolName);
  }
}

let sharedStore: ToolPolicyStore | null = null;
export function getSharedToolPolicyStore(adapter?: DatabaseAdapter | null): ToolPolicyStore {
  if (!sharedStore) sharedStore = new ToolPolicyStore(adapter);
  else if (adapter && !sharedStore.hasAdapter()) sharedStore.attachAdapter(adapter);
  return sharedStore;
}
export function setSharedToolPolicyStore(store: ToolPolicyStore | null): void { sharedStore = store; }
