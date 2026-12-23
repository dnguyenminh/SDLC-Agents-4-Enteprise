/**
 * The persistent `sandbox_exec` allowances ("Allow in this workspace" /
 * "Allow in all workspaces") on the VS Code Mementos: workspaceState for the
 * workspace scope, globalState for every workspace. Keys are
 * `executable + flag` (e.g. "node -e").
 */
import type * as vscode from "vscode";
import type { PersistentApprovalScope, SandboxApprovalStore } from "../pi-workflow/session-host/sandbox-approval-types";

/** The Memento key holding the allowed `executable + flag` list. */
export const SANDBOX_ALLOWED_KEYS = "sdlcAgents.sandbox.allowedDangerousArgs";

/** The allowed keys stored in one Memento. */
function keysOf(memento: vscode.Memento | undefined): string[] {
  const raw = memento?.get<unknown>(SANDBOX_ALLOWED_KEYS);
  return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string") : [];
}

/**
 * Build the store over the two Mementos (either may be absent — that scope
 * then never allows and `remember` fails loudly).
 */
export function createMementoApprovalStore(
  workspaceState: vscode.Memento | undefined, globalState: vscode.Memento | undefined,
): SandboxApprovalStore {
  const mementoOf = (scope: PersistentApprovalScope) => (scope === "workspace" ? workspaceState : globalState);
  return {
    allowedScope(key: string): PersistentApprovalScope | undefined {
      if (keysOf(workspaceState).includes(key)) return "workspace";
      if (keysOf(globalState).includes(key)) return "global";
      return undefined;
    },
    async remember(key: string, scope: PersistentApprovalScope): Promise<void> {
      const memento = mementoOf(scope);
      if (!memento) throw new Error(`no ${scope} storage available`);
      const keys = keysOf(memento);
      if (!keys.includes(key)) await memento.update(SANDBOX_ALLOWED_KEYS, [...keys, key]);
    },
  };
}
