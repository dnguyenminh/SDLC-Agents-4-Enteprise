/**
 * ChatPanelProvider — one-shot context-usage counters.
 * Owned by ChatPanelProvider and passed by reference into the extracted
 * context-usage helpers so both sides observe the same flags.
 *
 * SA4E-454 m3 Bug #5: the flags are PER TAB (a worker tab must get its own
 * steering/tool-definition count — a single global flag left every tab
 * after the first without them).
 */

export class CountedFlags {
  private readonly steeringTabs = new Set<string>();
  private readonly toolDefTabs = new Set<string>();

  isSteeringCounted(tabId: string): boolean { return this.steeringTabs.has(tabId); }
  markSteeringCounted(tabId: string): void { this.steeringTabs.add(tabId); }
  isToolDefsCounted(tabId: string): boolean { return this.toolDefTabs.has(tabId); }
  markToolDefsCounted(tabId: string): void { this.toolDefTabs.add(tabId); }

  /** SA4E-454 m3 review P1: Clear Chat / tab close resets the one-shot flags. */
  clearTab(tabId: string): void { this.steeringTabs.delete(tabId); this.toolDefTabs.delete(tabId); }
  clearAll(): void { this.steeringTabs.clear(); this.toolDefTabs.clear(); }
}
