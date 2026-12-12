/**
 * EBV — Verification cursor (system-driven state machine).
 *
 * The SYSTEM decides what to verify next and when a finding is unverifiable;
 * the model only reads and reports. States: pending → reading → bound |
 * unverifiable → done. Empty search ⇒ unverifiable + advance (never a loop).
 */
import type { FindingState, LedgerEntry, LedgerFile } from './evidence-ledger.js';

/** Nudge once on a duplicate query, then advance (small models can't self-correct). */
export const MAX_NUDGE = 1;

const now = (): string => new Date().toISOString();

/** The finding the cursor currently points at. */
export function activeFinding(file: LedgerFile): FindingState | undefined {
  return file.cursor.findings.find((f) => f.id === file.cursor.activeId);
}

/** First finding still pending/reading (the next cursor target). */
function nextOpen(file: LedgerFile): string | null {
  return file.cursor.findings.find((f) => f.status === 'pending' || f.status === 'reading')?.id ?? null;
}

/** Install the decomposed findings; citation-less ones are unverifiable at once. */
export function setFindings(file: LedgerFile, findings: FindingState[]): void {
  for (const f of findings) if (f.citations.length === 0) { f.status = 'unverifiable'; f.verdict = 'unverifiable'; }
  file.cursor.findings = findings;
  file.cursor.activeId = nextOpen(file);
}

/** Tag a ledger entry with the active finding (binding itself is done by bindFinding). */
export function onToolResult(file: LedgerFile, entry: LedgerEntry): void {
  const f = activeFinding(file);
  if (f && !entry.findingId) entry.findingId = f.id;
}

/** An empty search for the active finding ⇒ unverifiable, advance. Never trips. */
export function onEmptySearch(file: LedgerFile, _tool: string, _args: unknown): void {
  const f = activeFinding(file);
  if (f) { f.status = 'unverifiable'; f.verdict = 'unverifiable'; f.updatedAt = now(); }
  file.cursor.activeId = nextOpen(file);
}

/** A duplicate (already-empty) query: nudge once, then advance. */
export function onDuplicateQuery(file: LedgerFile, _entryId: string): 'nudge' | 'advance' {
  const f = activeFinding(file);
  if (!f) return 'advance';
  f.nudgeCount += 1;
  if (f.nudgeCount <= MAX_NUDGE) return 'nudge';
  f.status = 'unverifiable';
  f.verdict = 'unverifiable';
  f.updatedAt = now();
  file.cursor.activeId = nextOpen(file);
  return 'advance';
}

/** True when no finding is still pending/reading. */
export function allDone(file: LedgerFile): boolean {
  return file.cursor.findings.every((f) => f.status === 'bound' || f.status === 'unverifiable' || f.status === 'done');
}

/** The directive injected into the worker prompt each turn. */
export function nextDirective(file: LedgerFile): string {
  const f = activeFinding(file);
  if (!f) return 'All findings settled. Write the FINAL report: use only bound entries; mark unverifiable findings explicitly.';
  const refs = f.citations.length > 0 ? f.citations.join(', ') : '(no citation — mark UNVERIFIABLE)';
  return `F=${f.id}: read ${refs} then give a verdict. Cite ONLY file:line present in the LEDGER. Missing → UNVERIFIABLE, never invent.`;
}