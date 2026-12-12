/**
 * EBV — Citation binding. Ties every file:line / symbol a finding cites to a
 * REAL ledger entry (a read the worker actually performed). A citation with no
 * backing entry is an ORPHAN (hallucinated) — the finding is UNVERIFIABLE.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { extractCitations } from './finding-verify.js';
import type { FindingState, LedgerEntry, LedgerFile } from './evidence-ledger.js';

const FILE_LIKE = /\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh)$/i;
const CITATION_RE = /^([\w.@/-]+\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh))(?::(\d+)(?:-(\d+))?)?$/;

interface ParsedRef { file?: string; lineStart?: number; lineEnd?: number; symbol?: string }

/** Split a citation into file(+range) or symbol. */
export function parseCitation(citation: string): ParsedRef {
  const m = CITATION_RE.exec(citation.trim());
  if (m) return { file: m[1], lineStart: m[2] ? Number(m[2]) : undefined, lineEnd: m[3] ? Number(m[3]) : undefined };
  return { symbol: citation.trim() };
}

/** Same file cited at different depths (`a/b.ts` vs `x/a/b.ts`) — suffix match. */
function fileMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (!FILE_LIKE.test(a) || !FILE_LIKE.test(b)) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return long.endsWith(`/${short}`);
}

/** Read a cited file (size-bounded) and look for a symbol. */
function fileContains(root: string, rel: string, symbol: string): boolean {
  try {
    const abs = path.resolve(root, rel);
    if (fs.statSync(abs).size > 4_000_000) return false;
    return fs.readFileSync(abs, 'utf8').includes(symbol);
  } catch { return false; }
}

/** The ledger entry that backs one citation, or undefined (orphan). */
export function backingEntry(citation: string, ledger: LedgerFile): LedgerEntry | undefined {
  const p = parseCitation(citation);
  if (p.file) {
    for (const e of ledger.entries) {
      if (e.kind !== 'file-read' || !e.file || !fileMatch(e.file, p.file)) continue;
      if (p.lineStart && e.lineEnd && p.lineStart > e.lineEnd) continue; // cited line outside the read range
      return e;
    }
    return undefined;
  }
  if (p.symbol) {
    for (const e of ledger.entries) if (e.kind === 'symbol-search' && e.found && e.symbols.includes(p.symbol!)) return e;
    for (const e of ledger.entries) if (e.kind === 'file-read' && e.file && fileContains(ledger.workspaceRoot, e.file, p.symbol)) return e;
  }
  return undefined;
}

/** Bind one finding: every citation must have a backing entry → bound, else unverifiable. */
export function bindFinding(f: FindingState, ledger: LedgerFile): FindingState {
  const bound = new Set(f.boundEntryIds);
  const missing: string[] = [];
  for (const c of f.citations) {
    const e = backingEntry(c, ledger);
    if (e) bound.add(e.id); else missing.push(c);
  }
  const status = f.citations.length === 0 || missing.length > 0 ? 'unverifiable' : 'bound';
  return { ...f, boundEntryIds: [...bound], missingRefs: missing, status, updatedAt: new Date().toISOString() };
}

/** A NEW citation the model invented (not in the report) must be backed by a read. */
export function checkOrphanCitation(claimText: string, ledger: LedgerFile): { ok: boolean; missing: string[] } {
  const { files, symbols } = extractCitations(claimText);
  const missing = [...files, ...symbols].filter((r) => !backingEntry(r, ledger));
  return { ok: missing.length === 0, missing };
}