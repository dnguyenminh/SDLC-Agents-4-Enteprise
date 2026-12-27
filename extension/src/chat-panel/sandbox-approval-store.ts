/**
 * Persistent `sandbox_exec` and tool approval/deny lists on VS Code Mementos:
 * `workspaceState` for workspace scope, `globalState` for all workspaces.
 * Keys are `executable + flag` (e.g. "node -e") or `tool:<name>` (e.g. "tool:mem_search").
 */
import type * as vscode from "vscode";
import type { PersistentApprovalScope, SandboxApprovalStore } from "../pi-workflow/session-host/sandbox-approval-types";

/** The Memento key holding the allowed `executable + flag` / `tool:<name>` list. */
export const SANDBOX_ALLOWED_KEYS = "sdlcAgents.sandbox.allowedDangerousArgs";

/** The Memento key holding explicitly denied `executable + flag` / `tool:<name>` keys. */
export const SANDBOX_DENIED_KEYS = "sdlcAgents.sandbox.deniedKeys";

/** Read string entries stored under `storageKey` in one Memento. */
export function readApprovalKeys(memento: vscode.Memento | undefined, storageKey: string): string[] {
  const raw = memento?.get<unknown>(storageKey);
  return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string") : [];
}

/** Add `key` to `storageKey` on one Memento (deduplicated). */
async function addKey(memento: vscode.Memento | undefined, scope: PersistentApprovalScope, storageKey: string, key: string): Promise<void> {
  if (!memento) throw new Error(`no ${scope} storage available`);
  const keys = readApprovalKeys(memento, storageKey);
  if (!keys.includes(key)) await memento.update(storageKey, [...keys, key]);
}

/** Remove `key` from `storageKey` on one Memento (clears slot when empty). */
async function removeKey(memento: vscode.Memento | undefined, storageKey: string, key: string): Promise<void> {
  if (!memento) return;
  const next = readApprovalKeys(memento, storageKey).filter((k) => k !== key);
  await memento.update(storageKey, next.length > 0 ? next : undefined);
}

/**
 * Build the store over the two Mementos (either may be absent — that scope
 * then never allows/denies and `remember`/`rememberDeny` fails loudly).
 */
export function createMementoApprovalStore(
  workspaceState: vscode.Memento | undefined, globalState: vscode.Memento | undefined,
): SandboxApprovalStore {
  const mementoOf = (scope: PersistentApprovalScope) => (scope === "workspace" ? workspaceState : globalState);
  return {
    allowedScope(key: string): PersistentApprovalScope | undefined {
      if (readApprovalKeys(workspaceState, SANDBOX_ALLOWED_KEYS).includes(key)) return "workspace";
      if (readApprovalKeys(globalState, SANDBOX_ALLOWED_KEYS).includes(key)) return "global";
      return undefined;
    },
    deniedScope(key: string): PersistentApprovalScope | undefined {
      if (readApprovalKeys(workspaceState, SANDBOX_DENIED_KEYS).includes(key)) return "workspace";
      if (readApprovalKeys(globalState, SANDBOX_DENIED_KEYS).includes(key)) return "global";
      return undefined;
    },
    async remember(key: string, scope: PersistentApprovalScope): Promise<void> {
      const memento = mementoOf(scope);
      await addKey(memento, scope, SANDBOX_ALLOWED_KEYS, key);
      await removeKey(memento, SANDBOX_DENIED_KEYS, key);
    },
    async rememberDeny(key: string, scope: PersistentApprovalScope): Promise<void> {
      const memento = mementoOf(scope);
      await addKey(memento, scope, SANDBOX_DENIED_KEYS, key);
      await removeKey(memento, SANDBOX_ALLOWED_KEYS, key);
    },
  };
}
