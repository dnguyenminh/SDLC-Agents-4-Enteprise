/**
 * Tools & Approvals Manager Webview Panel controller (SA4E-483).
 * Merges static TOOLS, live backend `GET /mcp/tools/list`, and persisted allow/deny rules.
 * Supports proactive per-row Allow/Deny/Ask selection and registers SEC-483-03 override check.
 */
import * as vscode from 'vscode';
import {
  readApprovalKeys, SANDBOX_ALLOWED_KEYS, SANDBOX_DENIED_KEYS,
} from '../chat-panel/sandbox-approval-store';
import { setToolPolicyOverrideChecker } from '../pi-workflow/session-host/sandbox-approval-broker';
import { TOOLS } from '../pi-agent/extensions/tool-definitions';
import { BUILTIN_LOCAL_TOOLS } from './builtin-tools-catalog';
import { fetchRemoteToolCatalog, getCachedToolPolicy, type CatalogFetchOptions } from './tool-catalog-fetcher';
import {
  isLocalGrantOverriddenByPolicy, mergeToolCatalog, type ApprovalScope, type GrantDecision,
} from './tool-catalog-merge';
import { buildToolApprovalsHtml, generateCspNonce } from './tool-approvals-html';

export interface ToolApprovalsPanelOptions {
  backendUrl?: string;
  getAuthHeaders?: () => Record<string, string>;
}

type SetPolicyAction = 'ask' | 'allow-ws' | 'allow-global' | 'deny-ws' | 'deny-global';

interface PanelMessage {
  type?: string;
  key?: string;
  kind?: 'MCP Tool' | 'Sandbox' | 'Built-in';
  scope?: ApprovalScope;
  decision?: GrantDecision;
  action?: SetPolicyAction;
}

const storageKeyOf = (decision: GrantDecision) => (decision === 'deny' ? SANDBOX_DENIED_KEYS : SANDBOX_ALLOWED_KEYS);
const canonicalKey = (key: string, kind?: 'MCP Tool' | 'Sandbox' | 'Built-in') =>
  (kind === 'MCP Tool' || kind === 'Built-in') && !key.startsWith('tool:') ? `tool:${key}` : key;

async function removeFromSlot(memento: vscode.Memento, storageKey: string, key: string): Promise<void> {
  const next = readApprovalKeys(memento, storageKey).filter((k) => k !== key);
  await memento.update(storageKey, next.length > 0 ? next : undefined);
}

async function addToSlot(memento: vscode.Memento, storageKey: string, key: string): Promise<void> {
  const keys = readApprovalKeys(memento, storageKey);
  if (!keys.includes(key)) await memento.update(storageKey, [...keys, key]);
}

async function applyPolicyAction(context: vscode.ExtensionContext, msg: PanelMessage): Promise<void> {
  if (!msg.key || !msg.action) return;
  const key = canonicalKey(msg.key, msg.kind);
  const ws = context.workspaceState;
  const gl = context.globalState;
  if (msg.action === 'ask') {
    await removeFromSlot(ws, SANDBOX_ALLOWED_KEYS, key);
    await removeFromSlot(gl, SANDBOX_ALLOWED_KEYS, key);
    await removeFromSlot(ws, SANDBOX_DENIED_KEYS, key);
    await removeFromSlot(gl, SANDBOX_DENIED_KEYS, key);
    return;
  }
  const isAllow = msg.action.startsWith('allow-');
  const scope: ApprovalScope = msg.action.endsWith('-ws') ? 'workspace' : 'global';
  if (isAllow) {
    const policy = getCachedToolPolicy(key);
    if (policy?.visibility === 'hidden' || isLocalGrantOverriddenByPolicy(policy)) {
      void vscode.window.showWarningMessage(`Cannot set Always Allow for "${key}": restricted by backend server policy.`);
      return;
    }
  }
  const target = scope === 'workspace' ? ws : gl;
  await addToSlot(target, isAllow ? SANDBOX_ALLOWED_KEYS : SANDBOX_DENIED_KEYS, key);
  await removeFromSlot(target, isAllow ? SANDBOX_DENIED_KEYS : SANDBOX_ALLOWED_KEYS, key);
}

async function clearAll(context: vscode.ExtensionContext): Promise<void> {
  for (const m of [context.workspaceState, context.globalState]) {
    await m.update(SANDBOX_ALLOWED_KEYS, undefined);
    await m.update(SANDBOX_DENIED_KEYS, undefined);
  }
}

function totalSavedCount(context: vscode.ExtensionContext): number {
  return (
    readApprovalKeys(context.workspaceState, SANDBOX_ALLOWED_KEYS).length
    + readApprovalKeys(context.globalState, SANDBOX_ALLOWED_KEYS).length
    + readApprovalKeys(context.workspaceState, SANDBOX_DENIED_KEYS).length
    + readApprovalKeys(context.globalState, SANDBOX_DENIED_KEYS).length
  );
}

let activePanel: vscode.WebviewPanel | undefined;
let activeOptions: ToolApprovalsPanelOptions = {};
let refreshSeq = 0;

/** SEC-483-03: Install runtime approval override checker backed by cached backend policies. */
export function installRuntimeToolPolicyOverride(): void {
  setToolPolicyOverrideChecker((key) => isLocalGrantOverriddenByPolicy(getCachedToolPolicy(key)));
}

async function pushCatalog(context: vscode.ExtensionContext, panel: vscode.WebviewPanel): Promise<void> {
  const reqId = ++refreshSeq;
  const fetchOpts: CatalogFetchOptions = {
    baseUrl: activeOptions.backendUrl,
    getAuthHeaders: activeOptions.getAuthHeaders,
  };
  const remote = await fetchRemoteToolCatalog(fetchOpts);
  if (reqId !== refreshSeq || panel !== activePanel) return;
  const entries = mergeToolCatalog(
    [...TOOLS, ...BUILTIN_LOCAL_TOOLS],
    remote.tools,
    readApprovalKeys(context.workspaceState, SANDBOX_ALLOWED_KEYS),
    readApprovalKeys(context.globalState, SANDBOX_ALLOWED_KEYS),
    readApprovalKeys(context.workspaceState, SANDBOX_DENIED_KEYS),
    readApprovalKeys(context.globalState, SANDBOX_DENIED_KEYS),
  );
  void panel.webview.postMessage({
    type: 'catalog',
    entries,
    syncStatus: remote.syncStatus,
    syncedAt: remote.syncedAt,
    error: remote.error,
  });
}

/** Opens (or reveals) the Tools & Approvals Manager webview panel. */
export function openToolApprovalsPanel(
  context: vscode.ExtensionContext,
  options?: ToolApprovalsPanelOptions,
): void {
  if (options) activeOptions = options;
  installRuntimeToolPolicyOverride();
  if (activePanel) {
    activePanel.reveal(vscode.ViewColumn.Active);
    void pushCatalog(context, activePanel);
    return;
  }
  const panel = vscode.window.createWebviewPanel(
    'sdlcToolApprovals',
    'Tools & Approvals',
    vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true },
  );
  activePanel = panel;
  panel.webview.html = buildToolApprovalsHtml(generateCspNonce());

  panel.webview.onDidReceiveMessage(async (msg: PanelMessage) => {
    if (msg.type === 'refresh') { await pushCatalog(context, panel); return; }
    if (msg.type === 'setPolicy') { await applyPolicyAction(context, msg); await pushCatalog(context, panel); return; }
    if (msg.type === 'remove' && msg.key && (msg.scope === 'workspace' || msg.scope === 'global')) {
      const m = msg.scope === 'workspace' ? context.workspaceState : context.globalState;
      await removeFromSlot(m, storageKeyOf(msg.decision === 'deny' ? 'deny' : 'allow'), msg.key);
      await pushCatalog(context, panel);
      return;
    }
    if (msg.type === 'clearAll') {
      const count = totalSavedCount(context);
      if (count === 0) return;
      const ok = await vscode.window.showWarningMessage(
        `Clear all ${count} saved tool rules (allow & deny) in both workspace and global scopes? Backend server policies are NOT affected.`,
        { modal: true },
        'Clear All',
      );
      if (ok === 'Clear All') { await clearAll(context); await pushCatalog(context, panel); }
    }
  });

  panel.onDidDispose(() => { activePanel = undefined; });
}
