/**
 * TempKbValidator — Cross-validates main-context findings against offloaded
 * Session Temp KB entries (compacted thinking blocks + evicted tool results).
 *
 * Ensures that:
 * 1. Verified facts / file:line evidence offloaded during compaction are recovered
 *    if omitted from the main context's draft report.
 * 2. Claims that were explicitly ruled out (deadEnds) in earlier thinking turns
 *    are flagged during validation.
 * 3. Provides a compact Temp KB digest for worker synthesis prompts.
 */
import type {
  TempKbCompactedEntry,
  TempKbValidationSummary,
} from './models/temp-kb-compaction.js';
import { getOrCreateTempKbStore } from './temp-kb-compaction-store.js';

function collectUnique(lists: ReadonlyArray<ReadonlyArray<string>>, cap: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const item of list) {
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= cap) return out;
    }
  }
  return out;
}

/** Build a compact Temp KB evidence digest to inject into a worker's final synthesis turn. */
export function buildTempKbSynthesisContext(sessionId?: string, workspaceRoot?: string): string {
  if (!sessionId) return '';
  const entries = getOrCreateTempKbStore(sessionId, workspaceRoot).getEntries();
  if (entries.length === 0) return '';
  const files = collectUnique(entries.map((e) => e.fileLineRefs), 12);
  const facts = collectUnique(entries.map((e) => e.verifiedFacts), 8);
  const deadEnds = collectUnique(entries.map((e) => e.deadEnds), 5);
  const lines: string[] = [
    `[TEMP-KB COMPACTED CONTEXT (${entries.length} offloaded item(s) — cross-validate with your main context):]`,
  ];
  if (files.length > 0) lines.push(`- Inspected files/lines in Temp KB: ${files.join(', ')}`);
  if (facts.length > 0) lines.push(`- Key facts/findings from compacted thinking & tools:\n  • ${facts.join('\n  • ')}`);
  if (deadEnds.length > 0) lines.push(`- Eliminated dead-ends (do NOT report as bugs):\n  • ${deadEnds.join('\n  • ')}`);
  return lines.join('\n');
}

function classifyMainVsTempKb(mainReport: string, entries: readonly TempKbCompactedEntry[]) {
  const lowerMain = (mainReport ?? '').toLowerCase();
  const allRefs = collectUnique(entries.map((e) => e.fileLineRefs), 20);
  const confirmedRefs = allRefs.filter((ref) => {
    const baseFile = ref.split(':')[0]!.toLowerCase();
    return lowerMain.includes(baseFile);
  });
  const allFacts = collectUnique(entries.map((e) => e.verifiedFacts), 10);
  const recoveredFindings = allFacts.filter((fact) => {
    const tokens = fact.toLowerCase().split(/\W+/).filter((w) => w.length >= 5);
    const matched = tokens.filter((t) => lowerMain.includes(t));
    return tokens.length > 0 && matched.length < Math.min(2, tokens.length);
  });
  const allDeadEnds = collectUnique(entries.map((e) => e.deadEnds), 8);
  const flaggedDeadEnds = allDeadEnds.filter((de) => {
    const refMatch = de.match(/[A-Za-z0-9_.-]+\.(?:ts|js|py)/i);
    return refMatch ? lowerMain.includes(refMatch[0].toLowerCase()) : false;
  });
  return { confirmedRefs, recoveredFindings, flaggedDeadEnds };
}

/**
 * Cross-validate the main context's report against the Session Temp KB.
 * Returns structured validation metadata + a reconciliation block when the Temp KB
 * holds additional offloaded evidence.
 */
export function crossValidateWithTempKb(
  sessionId: string,
  mainReport: string,
  workspaceRoot?: string,
): TempKbValidationSummary {
  const entries = sessionId ? getOrCreateTempKbStore(sessionId, workspaceRoot).getEntries() : [];
  const thinkingEntries = entries.filter((e) => e.kind === 'thinking').length;
  const evictedToolEntries = entries.filter((e) => e.kind !== 'thinking').length;
  if (entries.length === 0) {
    return {
      totalTempKbEntries: 0, thinkingEntries: 0, evictedToolEntries: 0,
      confirmedRefs: [], recoveredFindings: [], flaggedDeadEnds: [], validationBlock: '',
    };
  }
  const { confirmedRefs, recoveredFindings, flaggedDeadEnds } = classifyMainVsTempKb(mainReport, entries);
  const lines: string[] = [
    `[TEMP-KB CROSS-VALIDATION: ${entries.length} compacted item(s) (${thinkingEntries} thinking, ${evictedToolEntries} evicted tool/turn)]`,
  ];
  if (confirmedRefs.length > 0) lines.push(`- Confirmed in both Main Context & Temp KB: ${confirmedRefs.join(', ')}`);
  if (recoveredFindings.length > 0) {
    lines.push(`- Recovered from Temp KB (compacted earlier):\n  • ${recoveredFindings.slice(0, 5).join('\n  • ')}`);
  }
  if (flaggedDeadEnds.length > 0) {
    lines.push(`- Ruled-out dead-ends noted in Temp KB:\n  • ${flaggedDeadEnds.slice(0, 3).join('\n  • ')}`);
  }
  return {
    totalTempKbEntries: entries.length,
    thinkingEntries,
    evictedToolEntries,
    confirmedRefs,
    recoveredFindings,
    flaggedDeadEnds,
    validationBlock: lines.join('\n'),
  };
}
