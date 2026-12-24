/**
 * context.ts — AdminContext factory for admin route handlers.
 * SA4E-50: authenticate/requireAuth are now async because validateSession,
 * getUserPermissions, and getUserById all return Promise<T>.
 */

import type { Logger } from 'pino';
import {
  validateSession,
  getUserPermissions,
  getUserById,
} from '../../../admin/admin-db.js';
import { loadConfig } from '../../../config/index.js';
import { DatabaseManager } from '../../../database/DatabaseManager.js';
import { getDbAdapter } from '../../../admin/db/core.js';
import { hashUserAgent } from '../../utils/ua.js';

export interface AdminContext {
  logger: Logger;
  registry?: any;
  /** SA4E-50: Typed repository access via DatabaseManager facade. */
  db: DatabaseManager;
  authenticate: (c: any) => Promise<any>;
  requireAuth: (c: any) => Promise<any>;
  checkPermission: (userId: string, requiredPermission: string) => Promise<{ has: boolean; roleData: Record<string, unknown> }>;
  requirePermission: (c: any, userId: string, requiredPermission: string) => Promise<any>;
  getRequestProjectId: (c: any) => string;
  /** SA4E-215: Ensure project is registered before accessing protected admin routes. */
  ensureProjectRegistered: (c: any) => Promise<string | Response>;
  mcpServerLogs: Record<string, any[]>;
  toolToggles: Record<string, Record<string, boolean>>;
  configOverrides: Record<string, Record<string, any>>;
  RESTART_REQUIRED_KEYS: Record<string, string[]>;
  kbLinks: Record<string, any[]>;
  kbTags: Record<string, string[]>;
  promotionQueue: any[];
  sseClients: Set<any>;
  SERVER_START_TIME: number;
}

export function createAdminContext(logger: Logger, registry?: any): AdminContext {
  const checkPermission = async (
    userId: string,
    requiredPermission: string,
  ): Promise<{ has: boolean; roleData: Record<string, unknown> }> => {
    const permissions = await getUserPermissions(userId);
    const perm = permissions.find(p => p.permissionId === requiredPermission);
    if (!perm) return { has: false, roleData: {} };
    return { has: true, roleData: perm.roleData };
  };

  const authenticate = async (c: any): Promise<any> => {
    const auth = c.req.header('Authorization') || '';
    const token = auth.replace('Bearer ', '');
    if (!token) return null;
    const userAgent = c.req.header('user-agent') || '';
    const uaHash = hashUserAgent(userAgent);
    const session = await validateSession(token, uaHash);
    if (!session) return null;

    const impersonateId = c.req.header('X-Impersonate') || '';
    if (impersonateId && impersonateId !== session.userId) {
      const { has } = await checkPermission(session.userId, 'RBAC_MANAGE');
      if (has) {
        const target = await getUserById(impersonateId);
        if (target) {
          return { userId: target.userId, username: target.username, accessGroupId: target.accessGroupId, impersonating: true };
        }
      }
    }
    return session;
  };

  const requireAuth = async (c: any): Promise<any> => {
    const user = await authenticate(c);
    if (!user) return c.json({ error: 'Unauthorized' }, 401);
    return user;
  };

  const requirePermission = async (
    c: any,
    userId: string,
    requiredPermission: string,
  ): Promise<any> => {
    const { has, roleData } = await checkPermission(userId, requiredPermission);
    if (!has) return c.json({ error: 'Forbidden: missing permission ' + requiredPermission }, 403);
    return { roleData };
  };

  const getRequestProjectId = (c: any): string => {
    const headerProjectId = c.req.header('X-Project-Id');
    if (headerProjectId) return headerProjectId;
    const queryProjectId = c.req.query('projectId');
    if (queryProjectId) return queryProjectId;
    return loadConfig().projectId;
  };

  /** SA4E-215: Ensure project is registered before accessing protected admin routes.
   *  Returns the projectId string if OK, or a Response if blocked.
   *  Callers should skip this check for routes that don't need project scope. */
  const ensureProjectRegistered = async (c: any): Promise<string | Response> => {
    const headerProjectId = c.req.header('X-Project-Id');
    const queryProjectId = c.req.query('projectId');
    const configProjectId = loadConfig().projectId;
    const projectId = headerProjectId || queryProjectId || configProjectId;
    if (!projectId || projectId === 'default') return ''; // Empty string = skip guard (backward compat)
    try {
      const adapter = getDbAdapter();
      const row = await adapter.getAsync<{ project_id: string }>(
        'SELECT project_id FROM project_registry WHERE project_id = ?',
        [projectId]
      );
      if (row) return projectId;
      // SA4E-375: Server-side auto-upsert project on first access to avoid PROJECT_NOT_REGISTERED
      const workspaceRoot = c.req.header('X-Workspace-Root') || '';
      const displayName = workspaceRoot ? workspaceRoot.split(/[\\/]/).pop() || projectId : projectId;
      try {
        await adapter.runAsync(
          `INSERT INTO project_registry (project_id, display_name, workspace_path, created_by, last_seen)
           VALUES (?, ?, ?, ?, current_timestamp)
           ON CONFLICT(project_id) DO UPDATE SET
             display_name = COALESCE(EXCLUDED.display_name, project_registry.display_name),
             workspace_path = COALESCE(EXCLUDED.workspace_path, project_registry.workspace_path),
             last_seen = current_timestamp`,
          [projectId, displayName, workspaceRoot, '']
        );
        logger.info({ projectId, displayName, workspaceRoot }, '[ensureProjectRegistered] auto-upserted project');
      } catch (upsertErr: any) {
        // Non-fatal: log and continue; subsequent requests may succeed
        logger.warn({ err: upsertErr, projectId }, '[ensureProjectRegistered] auto-upsert failed, proceeding');
      }
      return projectId;
    } catch (err: any) {
      logger.error({ err }, '[ensureProjectRegistered] check failed');
      return c.json({ __error: true, error: { code: 'INTERNAL_ERROR', message: err.message } }, 500);
    }
  };

  // SA4E-50: Wire DatabaseManager with pre-resolved adapters
  const db = DatabaseManager.createDefault(getDbAdapter(), getDbAdapter());

  return {
    logger,
    registry,
    db,
    authenticate,
    requireAuth,
    checkPermission,
    requirePermission,
    getRequestProjectId,
    ensureProjectRegistered,
    mcpServerLogs: {},
    toolToggles: {},
    configOverrides: {},
    RESTART_REQUIRED_KEYS: {
      server: ['port', 'host'],
      embedding: ['model', 'dimensions'],
      llm: ['provider', 'baseUrl'],
      kbRag: ['rerankerModelId'],
    },
    kbLinks: {},
    kbTags: {},
    promotionQueue: [],
    sseClients: new Set(),
    SERVER_START_TIME: Date.now(),
  };
}
