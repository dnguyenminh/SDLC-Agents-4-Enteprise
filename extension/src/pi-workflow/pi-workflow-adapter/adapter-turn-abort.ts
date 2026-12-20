/**
 * SA4E-454 (cancel-tab isolation): the per-turn AbortController is tagged with
 * the tab that STARTED the turn, so `cancel(tabId)` fired from an old subagent
 * tab never aborts the CURRENT chat tab's running turn (and vice versa).
 * Extracted from AdapterSessionTurns to keep that file under 200 lines.
 */
export class TurnAbortRegistry {
  private controller?: AbortController;
  private tabId?: string;

  /** Start a fresh turn abort scope owned by `tabId`; returns its controller. */
  begin(tabId: string): AbortController {
    this.controller = new AbortController();
    this.tabId = tabId;
    return this.controller;
  }

  /** The live turn signal (undefined between turns). */
  get signal(): AbortSignal | undefined {
    return this.controller?.signal;
  }

  /** Live controller for ctx plumbing (undefined between turns). */
  get value(): AbortController | undefined {
    return this.controller;
  }

  set value(controller: AbortController | undefined) {
    this.controller = controller;
  }

  /** Clear the scope only if it still owns `controller` (turn settled naturally). */
  clearIf(controller: AbortController): void {
    if (this.controller === controller) {
      this.controller = undefined;
      this.tabId = undefined;
    }
  }

  /**
   * Abort ONLY when the cancel targets the owning tab (or no tab was given).
   * Returns true when the turn abort scope was consumed.
   */
  cancel(tabId?: string): boolean {
    if (tabId && this.tabId && tabId !== this.tabId) return false;
    this.controller?.abort();
    this.controller = undefined;
    this.tabId = undefined;
    return true;
  }
}
