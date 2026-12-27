/**
 * Core types, Zod validation schemas, and defaults for centralized MCP tool policies (SA4E-483).
 */
import { z } from 'zod';

export type ToolVisibility = 'visible' | 'hidden';
export type ToolOutputMasking = 'none' | 'pii-secrets' | 'strict';
export type ToolApprovalPolicy = 'default' | 'always';

export interface ToolPolicyRecord {
  serverId: string;
  toolName: string;
  visibility: ToolVisibility;
  outputMasking: ToolOutputMasking;
  requireApproval: ToolApprovalPolicy;
  updatedBy: string | null;
  updatedAt: string;
}

export interface EffectiveToolPolicy extends ToolPolicyRecord {
  isDefault: boolean;
}

export type ToolPolicyPatch = {
  visibility?: ToolVisibility;
  outputMasking?: ToolOutputMasking;
  requireApproval?: ToolApprovalPolicy;
};

export const ToolVisibilitySchema = z.enum(['visible', 'hidden']);
export const ToolOutputMaskingSchema = z.enum(['none', 'pii-secrets', 'strict']);
export const ToolApprovalPolicySchema = z.enum(['default', 'always']);

export const ToolPolicyPatchSchema = z
  .object({
    visibility: ToolVisibilitySchema.optional(),
    outputMasking: ToolOutputMaskingSchema.optional(),
    requireApproval: ToolApprovalPolicySchema.optional(),
  })
  .refine(
    (v) =>
      v.visibility !== undefined ||
      v.outputMasking !== undefined ||
      v.requireApproval !== undefined,
    { message: 'At least one policy field (visibility, outputMasking, requireApproval) is required' },
  );

/** Default read-data tools that receive `'pii-secrets'` masking when no DB override exists (BR-06). */
export const DEFAULT_READ_DATA_TOOLS: ReadonlySet<string> = new Set([
  'mem_get',
  'mem_search',
  'mem_generate',
  'code_search',
  'get_curated_context',
  'get_module_context',
  'jira_get_issue',
]);

/** Internal code-intel tool categories mapped to canonical serverId `'code-intel'` (OI-04). */
export const INTERNAL_TOOL_CATEGORIES: ReadonlySet<string> = new Set([
  'memory',
  'code',
  'orchestration',
  'analytics',
  'kb-graph',
  'utility',
  'web',
  'sandbox',
]);
