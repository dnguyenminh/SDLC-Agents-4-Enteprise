/**
 * SA4E-454 dot 8.5.1 Muc 2C — the SEVERITY FIDELITY pass of the sanitizer.
 *
 * LIVE EVIDENCE (`dfbfb54d`, F-01): the verified-findings store held
 * `ai-context-commands.ts:50-52` at severity LOW, but the coordinator's report
 * opened with `🔴 HIGH — crash runtime` — an INFLATED severity shipped as fact.
 *
 * THE RULE (in-band, never delete, idempotent): for every finding block
 * (`### …` heading to the next heading) OUTSIDE the Refuted/Gaps sections that
 * maps to a HOST-VERIFIED record (by `F-xx` id or by `file_path`), a claimed
 * severity whose rank EXCEEDS the max verified rank of that record's file gets
 * the soft label `[SYSTEM-CHECK: verified severity is <V>, not <C>]`.
 * A file with several verified records uses the MAX rank (one file may carry a
 * LOW and a HIGH defect — an honest HIGH report must not be demoted).
 */
import { readVerifiedFindings } from './verified-findings-store.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';

/** The canonical severity ranks (the store's own enum). */
const SEVERITY_RANK: Record<string, number> = { LOW: 1, MEDIUM: 2, MODERATE: 2, HIGH: 3, CRITICAL: 4 };

/** The in-band label (idempotent — `verified severity is` marks a labelled line). */
const SEVERITY_NOTED_RE = /\[SYSTEM-CHECK:\s*verified severity is\b/i;

/** The max verified rank across the records of ONE normalized file path. */
function maxRankForFile(records: readonly VerifiedFindingRecord[], file: string): number | undefined {
  const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase().replace(/:\d+([ \t]*[-–—][ \t]*\d+)?$/, '');
  const target = norm(file);
  if (!target) return undefined;
  const hits = records.filter((r) => {
    const rp = norm(r.file_path);
    return rp === target || rp.endsWith('/' + target) || target.endsWith('/' + rp) || rp.endsWith(target) || target.endsWith(rp);
  });
  if (hits.length === 0) return undefined;
  return Math.max(...hits.map((r) => SEVERITY_RANK[r.severity] ?? 0));
}

/** The claimed severity of one line — dot 8.5.2 Muc 2: bold `**Severity:**`, emoji, AND the heading parenthetical (`### 🔴 Lỗi #1 (HIGH — …)`). */
export function claimedSeverityOf(line: string): { name: string; rank: number } | undefined {
  const bold = /\*{0,2}Severity:\*{0,2}\s*(?:[🔴🟠🟡🟢]\s*)?\b(CRITICAL|HIGH|MEDIUM|MODERATE|LOW)\b/i.exec(line);
  const m = bold ?? /^#{1,6}\s.*\((CRITICAL|HIGH|MEDIUM|MODERATE|LOW)\b/i.exec(line)
    ?? /[🔴🟠🟡]\s*\b(CRITICAL|HIGH|MEDIUM|MODERATE|LOW)\b/i.exec(line);
  if (!m) return undefined;
  const name = m[1]!.toUpperCase();
  return { name, rank: SEVERITY_RANK[name] ?? 0 };
}

/** The nearest `- **File:** path` ABOVE line `i` (inside a small block window). */
function fileCitationAbove(lines: readonly string[], i: number): string | undefined {
  for (let j = i; j >= Math.max(0, i - 6); j--) {
    const m = /\*\*File:\*\*\s*`?([^`\n]+?)`?\s*$/.exec(lines[j] ?? '');
    if (m) return m[1]!.trim();
  }
  return undefined;
}

/** The `F-xx` id on line `i` or in its small block window above. */
function findingIdAbove(lines: readonly string[], i: number): string | undefined {
  for (let j = i; j >= Math.max(0, i - 6); j--) {
    const m = /\bF-\d{1,3}\b/i.exec(lines[j] ?? '');
    if (m) return m[0];
  }
  return undefined;
}

/** The nearest `- **File:** path` / `F-xx` BELOW a heading (≤ 4 lines, stop at a new heading). */
function citationBelow(lines: readonly string[], heading: number): { file?: string; id?: string } {
  const out: { file?: string; id?: string } = {};
  for (let j = heading + 1; j < Math.min(lines.length, heading + 5); j++) {
    if (/^#{1,6}\s/.test(lines[j]!)) break;
    if (!out.file) {
      const m = /\*\*File:\*\*\s*`?([^`\n]+?)`?\s*$/.exec(lines[j] ?? '');
      if (m) out.file = m[1]!.trim();
    }
    if (!out.id) {
      const f = /\bF-\d{1,3}\b/i.exec(lines[j] ?? '');
      if (f) out.id = f[0];
    }
    if (out.file && out.id) break;
  }
  return out;
}

/** TRUE while line `i` sits inside a `## … Refuted / bị bác` or `Gaps` section. */
function inExcludedSection(lines: readonly string[], i: number): boolean {
  for (let j = i; j >= 0; j--) {
    if (!/^#{1,6}\s/.test(lines[j]!)) continue;
    return /(?:refuted|bị bác|gaps?\b)/i.test(lines[j]!);
  }
  return false;
}

/** The label text of one inflated line. */
function severityNote(verified: string, claimed: string): string {
  return `[SYSTEM-CHECK: verified severity is ${verified}, not ${claimed}]`;
}

/** The inflated label of ONE line (or `undefined` when the severity is honest). */
function labelForLine(
  lines: readonly string[], out: readonly string[], i: number, records: readonly VerifiedFindingRecord[],
): string | undefined {
  if (!out[i]!.trim() || SEVERITY_NOTED_RE.test(out[i]!)) return undefined;
  if (inExcludedSection(lines, i)) return undefined;
  const claimed = claimedSeverityOf(lines[i]!);
  if (!claimed) return undefined;
  // map the block to a verified record: by F-xx id, else by `- **File:** path`.
  // dot 8.5.2 Muc 2: a HEADING line maps via the citations BELOW it (the real
  // `dfbfb54d` block has `- **File:** …` AFTER `### 🔴 Lỗi #1 (HIGH …)`); a
  // bullet line maps via the citations ABOVE it.
  const isHeading = /^#{1,6}\s/.test(lines[i]!);
  const below = isHeading ? citationBelow(lines, i) : {};
  const id = below.id ?? findingIdAbove(lines, i);
  const maxRank = id
    ? Math.max(0, ...records.filter((r) => r.id === id).map((r) => SEVERITY_RANK[r.severity] ?? 0))
    : maxRankForFile(records, below.file ?? fileCitationAbove(lines, i) ?? '\u0000');
  if (!maxRank || maxRank <= 0 || claimed.rank <= maxRank) return undefined;
  const verifiedName = Object.entries(SEVERITY_RANK).find(([, rank]) => rank === maxRank)?.[0] ?? 'UNKNOWN';
  return severityNote(verifiedName, claimed.name);
}

/**
 * Label every inflated severity claim that maps to a HOST-VERIFIED record.
 * No-op without a session / without a verified-findings store.
 */
export function downgradeSeverityFidelity(
  lines: readonly string[], out: string[], root: string, sessionId?: string,
): number {
  void root;
  if (!sessionId) return 0;
  const records = readVerifiedFindings(sessionId, root);
  if (records.length === 0) return 0;
  let labelled = 0;
  for (let i = 0; i < lines.length; i++) {
    const note = labelForLine(lines, out, i, records);
    if (!note) continue;
    out[i] = `${out[i]} ${note}`;
    labelled++;
  }
  return labelled;
}