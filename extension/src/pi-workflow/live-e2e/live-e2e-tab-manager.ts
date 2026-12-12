/**
 * SA4E-445 — the HEADLESS peer tab manager of the live E2E.
 *
 * WHY: the auto-delegation path refuses to spawn workers when no tab manager
 * is registered (`autoDelegateLargeTask` → `getPeerTabManager()`), so the E2E
 * must register one. The manager creates REAL tab ids (UUID) so the worker
 * transcripts land under `.pi/sessions/<workerTabId>/` exactly like a visible
 * tab would — there is NO UI in a headless run, so nothing is rendered.
 */
import { v4 as uuidv4 } from 'uuid';
import type { PeerTabManager, PeerSpawnedTab, SpawnTabOptions } from '../peer/tab-types.js';

/** The tab manager of the live E2E (no UI — tabs exist only as ids). */
export class LiveE2eTabManager implements PeerTabManager {
  /** Every tab this manager created (the run manifest reports them). */
  readonly created: PeerSpawnedTab[] = [];

  /** Create ONE worker tab (a REAL id — the transcript + evidence follow it). */
  async createTab(opts?: SpawnTabOptions): Promise<PeerSpawnedTab> {
    const tab: PeerSpawnedTab = {
      tabId: uuidv4(),
      role: opts?.role ?? 'worker',
      title: opts?.title,
      headless: opts?.headless,
      model: opts?.model,
      parentTabId: opts?.parentTabId,
    };
    this.created.push(tab);
    return tab;
  }

  /** Close a worker tab (the headless run has no UI to tear down). */
  async closeTab(_tabId: string): Promise<void> { /* no UI — nothing to close */ }
}
