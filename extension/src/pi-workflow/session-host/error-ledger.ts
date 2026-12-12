/**
 * SA4E-445 (12-Factor F9) — ERROR LEDGER.
 *
 * Folds every tool failure into a per-(tool,class) entry, RESOLVES it when a
 * later call of the same tool succeeds, and escalates to the human after N
 * consecutive failures. The ledger is the "compact errors into context" state:
 * resolved errors are hidden from the context; active ones are surfaced.
 */

/** One folded error entry. */
export interface ErrorLedgerEntry {
  tool: string;
  cls: string;
  count: number;
  message: string;
  firstSeen: string;
  resolved: boolean;
}

/** The per-session error ledger (system-owned, never model-written). */
export class ErrorLedger {
  private readonly entries = new Map<string, ErrorLedgerEntry>();

  private key(tool: string, cls: string): string {
    return `${tool}::${cls}`;
  }

  /** Record one tool failure (increments the counter). */
  recordFailure(tool: string, cls: string, message: string): void {
    const key = this.key(tool, cls);
    const hit = this.entries.get(key);
    if (hit) { hit.count++; hit.message = message; hit.resolved = false; return; }
    this.entries.set(key, { tool, cls, count: 1, message, firstSeen: new Date().toISOString(), resolved: false });
  }

  /** A successful call of `tool` resolves every entry of that tool. */
  resolve(tool: string): void {
    for (const entry of this.entries.values()) {
      if (entry.tool === tool) entry.resolved = true;
    }
  }

  /** The still-active (unresolved) entries. */
  active(): ErrorLedgerEntry[] {
    return [...this.entries.values()].filter((e) => !e.resolved);
  }

  /**
   * SA4E-411 (12-Factor P1-2) — true when `tool` HAS entries and EVERY one of
   * them is resolved, i.e. the tool failed earlier but has since succeeded.
   * Used to drop healed failures from the synthesis context: keeping them
   * re-poisons the context with problems that no longer exist.
   */
  isFullyResolved(tool: string): boolean {
    let sawAny = false;
    for (const entry of this.entries.values()) {
      if (entry.tool !== tool) continue;
      sawAny = true;
      if (!entry.resolved) return false;
    }
    return sawAny;
  }

  /** True when any active entry reached the escalation threshold. */
  shouldEscalate(limit = 3): boolean {
    return this.active().some((e) => e.count >= limit);
  }

  /** Drop every entry (new turn / teardown). */
  reset(): void {
    this.entries.clear();
  }
}