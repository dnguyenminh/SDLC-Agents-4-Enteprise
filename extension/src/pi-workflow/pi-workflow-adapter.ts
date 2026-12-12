/**
 * PiWorkflowAdapter facade — real adapter exposing the legacy LangGraphEngine
 * surface on top of PiWorkflowEngine (SEC-289-03 gateHandler, SA4E-333/334/355).
 * Implementation: ./pi-workflow-adapter/ (core, session-turns, legacy-turns,
 * legacy-helpers).
 */
import { AdapterLegacyTurns } from './pi-workflow-adapter/adapter-legacy-turns.js';
import { clearAllChatHistory } from './pi-workflow-adapter/adapter-chat-history.js';

export class PiWorkflowAdapter extends AdapterLegacyTurns {
  /**
   * SA4E-445 — clear EVERY tab's chat history + purge the session evidence.
   *
   * @param extraTabIds tabs the webview knows but the engine never saw.
   * @returns the tab ids whose history/evidence was cleared.
   */
  async clearAllChatHistory(extraTabIds: readonly string[] = []): Promise<string[]> {
    return clearAllChatHistory({
      store: this.store,
      workspaceRoot: this.workspaceRoot,
      mcpBridge: this.mcpBridge,
      extraTabIds,
    });
  }
}
