/**
 * SA4E-445 — the engine side of "clear ALL chat history".
 *
 * (Split out of `adapter-core.ts` — that file is already over the 200-line
 * standard; this module owns ONE concern: wipe the transcripts + the session
 * evidence they left on disk.)
 *
 * WHY THE EVIDENCE MUST GO TOO:
 *   the transcript the user sees is only ONE copy of the conversation. The
 *   session evidence (`.pi/sessions/<tabId>/`) is the SECOND copy — the
 *   worker's own reading notes, the ledger, the findings. Leaving it behind
 *   would resurrect the old context on the next turn of the same tab.
 */
import { purgeSessionEvidence } from '../session-host/session-evidence-store.js';
// SA4E-445 PHẦN 17 (P1-2): the SDK transcripts + the in-RAM session hosts.
import { purgeSessionTranscripts } from '../session-host/session-transcript-purge.js';
import { evictSessionHost } from '../session-host/registry.js';
import { getAgentRuns } from '../peer/agent-runs.js';
import type { McpBridge } from '../../mcp/mcp-bridge';
import type { PiStateStore } from '../pi-workflow-state-store.js';

export interface ChatHistoryClearDeps {
  /** The per-tab history + pipeline state store. */
  store: PiStateStore;
  /** The workspace root — the evidence lives under it. */
  workspaceRoot: string;
  /** The KB bridge (the evidence purge may need it). */
  mcpBridge: McpBridge;
  /** Tabs the WEBVIEW knows but the engine never saw (no message sent). */
  extraTabIds?: readonly string[];
}

/**
 * Clear every tab's chat history + purge the session evidence of every tab.
 *
 * @returns the tab ids whose history/evidence was cleared.
 */
export async function clearAllChatHistory(deps: ChatHistoryClearDeps): Promise<string[]> {
  const engineTabIds = deps.store.clearAllChatHistory();
  const tabIds = Array.from(new Set([...engineTabIds, ...(deps.extraTabIds ?? [])]));
  for (const tabId of tabIds) {
    try {
      await purgeSessionEvidence(tabId, deps.workspaceRoot, deps.mcpBridge);
    } catch (err) {
      // A missing evidence store is the NORMAL case (a tab that never ran a
      // worker) — the wipe of the OTHER tabs must still succeed.
      console.warn(`[chat-history-clear] evidence purge failed for tab ${tabId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  // SA4E-445 PHẦN 17 (P1-2): the SDK TRANSCRIPTS (`.pi/sessions/*.jsonl`).
  // The evidence purge above only removes `.pi/sessions/<tabId>/` — the
  // transcripts of the coordinator AND of every worker stayed on disk (18
  // files after the UAT session). The command is "clear ALL", so they go too.
  purgeSessionTranscripts(deps.workspaceRoot);
  // The in-RAM hosts hold the OLD conversation: evicted, the next turn starts
  // a fresh session instead of re-persisting the cleared messages.
  evictHosts(deps.workspaceRoot, [...tabIds, ...workerTabIds()]);
  return tabIds;
}

/** The tab ids of every delegated worker run (their hosts are cached too). */
function workerTabIds(): string[] {
  try {
    return getAgentRuns().list().map((run) => run.tabId).filter((id) => !!id);
  } catch {
    return [];
  }
}

/** Evict the cached session hosts of the given tabs (best effort). */
function evictHosts(workspaceRoot: string, tabIds: readonly string[]): void {
  for (const tabId of tabIds) {
    try {
      evictSessionHost(workspaceRoot, tabId);
    } catch {
      // An invalid tab id must never break the wipe.
    }
  }
}
