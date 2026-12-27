/**
 * Admin handler for PUT /api/admin/mcp/servers/:id/tools/:toolName/policy (SA4E-483).
 * Validates body with Zod, writes through ToolPolicyStore (immediate cache invalidation),
 * and records audit log fail-safely (SEC-483-07: keep committed policy, CRITICAL log on audit error).
 */
import { recordAudit } from '../../../admin/admin-db.js';
import type { AdminContext } from './context.js';
import { addMcpLog } from './mcp-log.js';
import { rejectDisallowedServer } from '../mcp/mcp-server-scope.js';
import { ToolPolicyPatchSchema } from '../../tool-policy/tool-policy-types.js';

export const AUDIT_ACTION_TOOL_POLICY_UPDATE = 'mcp.tool_policy.update';

function extractClientIp(c: any): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return c.req.header('x-real-ip') || '';
}

/** PUT /api/admin/mcp/servers/:id/tools/:toolName/policy */
export async function updateAdminMcpToolPolicyHandler(ctx: AdminContext, c: any): Promise<Response> {
  const user = await ctx.requireAuth(c);
  if (user instanceof Response) return user;
  const permCheck = await ctx.requirePermission(c, user.userId, 'MCP_MANAGE');
  if (permCheck instanceof Response) return permCheck;

  const serverId = c.req.param('id');
  const denial = rejectDisallowedServer(c, permCheck.roleData, serverId);
  if (denial) return denial;

  const toolName = c.req.param('toolName');
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = ToolPolicyPatchSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => i.message).join('; ');
    return c.json({ error: message }, 400);
  }

  try {
    const before = await ctx.toolPolicyStore.getEffectivePolicy(serverId, toolName);
    const after = await ctx.toolPolicyStore.upsertPolicy(serverId, toolName, parsed.data, user.userId);

    // Keep backward-compatible RAM mirror synchronized during transition
    if (!ctx.toolToggles[serverId]) ctx.toolToggles[serverId] = {};
    ctx.toolToggles[serverId][toolName] = after.visibility !== 'hidden';

    addMcpLog(
      ctx,
      serverId,
      'INFO',
      `Tool policy "${toolName}" updated by ${user.username} (visibility=${after.visibility}, masking=${after.outputMasking}, approval=${after.requireApproval})`,
    );

    const ip = extractClientIp(c);
    try {
      await recordAudit(
        user.userId,
        user.username,
        AUDIT_ACTION_TOOL_POLICY_UPDATE,
        'mcp',
        `${serverId}/${toolName}`,
        JSON.stringify({ before, after }),
        ip,
      );
    } catch (auditErr) {
      // OI-03 / SEC-483-07: keep committed security policy update, emit CRITICAL alert log
      ctx.logger.error(
        {
          severity: 'CRITICAL',
          err: auditErr,
          serverId,
          toolName,
          userId: user.userId,
          action: AUDIT_ACTION_TOOL_POLICY_UPDATE,
          before,
          after,
        },
        'CRITICAL: Failed to record audit log for MCP tool policy update',
      );
    }

    return c.json({ success: true, policy: after });
  } catch (err) {
    ctx.logger.error({ err, serverId, toolName }, 'Failed to update MCP tool policy');
    return c.json({ error: 'Failed to update tool policy' }, 500);
  }
}
