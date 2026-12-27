/** Custom tool assembly for one session host. */
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { isCoreEngineTool } from '../../pi-agent/extensions/tool-definitions.js';
import { createWorkspaceInfoTool, toSessionToolDefinition } from '../workspace-info-tool.js';
import { createReadMethodTool } from '../skeleton/read-method-tool.js';
import { createReadCodeBlockTool, READ_CODE_BLOCK_TOOL_NAME } from '../skeleton/read-code-block-tool.js';
import type { SkeletonRuntime } from '../skeleton/skeleton-wiring.js';
import { getAgentRuns } from '../peer/agent-runs.js';
import { buildSubmitFindingTool } from '../peer/submit-finding-tool.js';
import { buildSandboxExecTool, wrapWriteToolsWithStagedPatch } from './engine-safe-tools.js';
import { createAuditLocTool } from './audit-loc-tool.js';
import { createKbBatchIndexTool, resolveKbDocIngestFn } from './kb-batch-index-tool.js';
import type { StatusFormatOptions } from './kb-batch-status-format.js';
import { wrapReportWriteGuard } from './report-write-guard.js';
import { buildGuardedReadOnlyTools, wrapBuiltInToolWithGuardrail } from './local-tool-guardrail.js';
import { requestSandboxApproval } from './sandbox-approval-broker.js';
import { isEnginePinActive } from './host-engine-pin.js';
import type { EngineSessionPin, SessionHostOptions } from './types.js';

type PiCoding = typeof import('@earendil-works/pi-coding-agent');
export interface HostCustomToolsParams {
  opts: SessionHostOptions;
  skeletonRuntime: SkeletonRuntime;
  bridgeTools: AgentTool[];
  peerToolDefs: unknown[];
  getEnginePin: () => EngineSessionPin | undefined;
  getStatusOpts?: () => StatusFormatOptions | undefined;
}

function buildWorkerFindingTools(p: HostCustomToolsParams): unknown[] {
  if (p.opts.isPeerWorker !== true) return [];
  const run = p.opts.tabId ? getAgentRuns().getByTab(p.opts.tabId) : undefined;
  const parentTabId = run?.parentTabId ?? p.opts.parentTabId;
  if (!parentTabId) return [];
  return [toSessionToolDefinition(buildSubmitFindingTool({
    workspaceRoot: p.opts.workspaceRoot, parentTabId,
    workerTabId: p.opts.tabId ?? run?.tabId ?? '', role: p.opts.role ?? run?.role ?? '',
    assignedScope: run?.scope, round: run?.round ?? 1,
  }))];
}

function readTools(p: HostCustomToolsParams, engineActive: boolean): unknown[] {
  const readMethod = engineActive ? [] : [toSessionToolDefinition(
    createReadMethodTool(p.opts.workspaceRoot, p.skeletonRuntime.locator, p.skeletonRuntime.checker),
  )];
  return [
    toSessionToolDefinition(createWorkspaceInfoTool(p.opts.workspaceRoot, engineActive ? undefined : p.skeletonRuntime.mapProvider)),
    ...readMethod,
    toSessionToolDefinition(createReadCodeBlockTool(p.opts.workspaceRoot, p.skeletonRuntime.locator)),
    createAuditLocTool(p.opts.workspaceRoot, p.bridgeTools),
  ];
}

function bridgeTools(p: HostCustomToolsParams, engineActive: boolean): unknown[] {
  return p.bridgeTools
    .filter((t) => t.name !== READ_CODE_BLOCK_TOOL_NAME && (engineActive || !isCoreEngineTool(t.name)))
    .map((t) => ({ ...toSessionToolDefinition(t), promptSnippet: undefined, promptGuidelines: undefined }));
}

function mutationTools(piCoding: PiCoding, p: HostCustomToolsParams): unknown[] {
  const options = {
    workspaceRoot: p.opts.workspaceRoot, engineSessionConfig: p.opts.engineSessionConfig,
    getEnginePin: p.getEnginePin, patchApprovalGate: p.opts.patchApprovalGate,
  };
  return [
    ...wrapReportWriteGuard(
      wrapWriteToolsWithStagedPatch(piCoding, options).map((t) => wrapBuiltInToolWithGuardrail(t)),
      p.opts.workspaceRoot, p.opts.tabId,
    ),
    // DANGEROUS_ARG_FORBIDDEN → in-chat "Allow once" / "Deny" card on THIS tab; one
    // deny set per host (= per tab session) so a denied rule never asks again.
    buildSandboxExecTool({
      ...options, deniedRules: new Set<string>(), allowedKeys: new Set<string>(),
      confirmDangerousArg: (info, signal) => requestSandboxApproval(info, info.detail, p.opts.tabId, signal),
    }),
    createKbBatchIndexTool(p.opts.workspaceRoot, resolveKbDocIngestFn(p.bridgeTools), p.opts.tabId, p.getStatusOpts),
  ];
}

export function buildHostCustomTools(piCoding: PiCoding, p: HostCustomToolsParams): unknown[] {
  const engineActive = isEnginePinActive(p.getEnginePin());
  return [
    ...buildGuardedReadOnlyTools(piCoding as never, p.opts.workspaceRoot),
    ...readTools(p, engineActive), ...bridgeTools(p, engineActive),
    ...buildWorkerFindingTools(p), ...p.peerToolDefs, ...mutationTools(piCoding, p),
  ];
}
