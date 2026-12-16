/**
 * SA4E-454 dot 8.3.2 — write an `sdlcAgents.llm.*` setting so a WORKSPACE
 * override cannot shadow it (UAT 07:29:46: `.vscode/settings.json` pinned
 * `sdlcAgents.llm.provider: "nvidia"`, every Global-only write was overridden,
 * the chat picker "switched" to LMStudio but the turn still ran nvidia → 404).
 *
 * A value in the Workspace scope SHADOWS the Global scope on every read, so a
 * Global-only write is invisible while the workspace file exists. After the
 * Global write we mirror it into the Workspace (and WorkspaceFolder) scope
 * WHENEVER an override is present there, so the switch actually sticks.
 */
import * as vscode from "vscode";

/**
 * Write `sdlcAgents.<key>` globally AND mirror it into any scope that currently
 * holds an override (Workspace / WorkspaceFolder), so the new value wins.
 * Fail-safe: a missing / read-only workspace never breaks the write.
 */
export async function writeLlmSetting(key: string, value: unknown): Promise<void> {
  const config = vscode.workspace.getConfiguration("sdlcAgents");
  await config.update(key, value, vscode.ConfigurationTarget.Global);
  try {
    const inspected = config.inspect<unknown>(key);
    if (inspected?.workspaceValue !== undefined) {
      await config.update(key, value, vscode.ConfigurationTarget.Workspace);
    }
    if (inspected?.workspaceFolderValue !== undefined) {
      await config.update(key, value, vscode.ConfigurationTarget.WorkspaceFolder);
    }
  } catch {
    // fail-safe: no workspace open / read-only settings — the global write
    // already landed; a shadowing override is an edge case we cannot fix here.
  }
}
