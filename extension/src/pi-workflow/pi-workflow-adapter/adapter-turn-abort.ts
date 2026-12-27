/**
 * SA4E-454 (cancel-tab isolation): every per-turn AbortController is tagged with
 * the tab that STARTED the turn, so `cancel(tabId)` fired from an old subagent
 * tab never aborts the CURRENT chat tab's running turn (and vice versa).
 * Extracted from AdapterSessionTurns to keep that file under 200 lines.
 *
 * Turns of one adapter are FIFO-queued, so several scopes can be live at once
 * (the running turn + the queued ones). Each turn keeps its OWN controller;
 * `signal`/`value` expose the latest one only for ctx plumbing defaults.
 */
interface TurnScope {
  controller: AbortController;
  tabId?: string;
}
export class TurnAbortRegistry {
  private scopes: TurnScope[] = [];
  /** Start a fresh turn abort scope owned by `tabId`; returns its controller. */
  begin(tabId: string): AbortController {
    const controller = new AbortController();
    this.scopes.push({ controller, tabId });
    return controller;
  }
  /** The latest live turn signal (undefined between turns). */
  get signal(): AbortSignal | undefined {
    return this.value?.signal;
  }
  /** Latest live controller for ctx plumbing (undefined between turns). */
  get value(): AbortController | undefined {
    return this.scopes[this.scopes.length - 1]?.controller;
  }
  /**
   * Replace the latest scope's controller, KEEPING its tab tag. The old setter
   * popped the scope and pushed an untagged one — an untagged scope is hit by a
   * cancel from ANY tab, which broke the cancel-tab isolation above.
   */
  set value(controller: AbortController | undefined) {
    const last = this.scopes.pop();
    if (controller) this.scopes.push({ controller, tabId: last?.tabId });
  }
  /** Clear the scope that owns `controller` (turn settled naturally). */
  clearIf(controller: AbortController): void {
    this.scopes = this.scopes.filter((s) => s.controller !== controller);
  }
  /**
   * SA4E-482 (OI-04): abort ONLY the currently running (oldest) scope of `tabId`,
   * leaving any queued scopes untouched.
   */
  cancelCurrentOnly(tabId: string): boolean {
    if (!tabId) return false;
    const idx = this.scopes.findIndex((s) => s.tabId === tabId);
    if (idx === -1) return false;
    const [active] = this.scopes.splice(idx, 1);
    active.controller.abort();
    return true;
  }
  /**
   * Abort EVERY live scope owned by `tabId` (or all when no tab was given).
   * Returns false when scopes exist but none belongs to the targeted tab.
   */
  cancelAll(tabId?: string): boolean {
    const hit = (s: TurnScope) => !tabId || !s.tabId || s.tabId === tabId;
    if (this.scopes.length > 0 && !this.scopes.some(hit)) return false;
    for (const s of this.scopes.filter(hit)) s.controller.abort();
    this.scopes = this.scopes.filter((s) => !hit(s));
    return true;
  }
  /** @deprecated Kept for legacy unit tests; delegates to cancelAll(). */
  cancel(tabId?: string): boolean {
    return this.cancelAll(tabId);
  }
}
