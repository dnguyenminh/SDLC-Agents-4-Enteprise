/**
 * SA4E-445 — the FILE CONTEXT of one verification run.
 *
 * TWO jobs (they belong together — they are the two ways a report is grounded
 * in the REAL workspace):
 *
 * 1. `checkFiles` — resolve every cited file against the workspace (the
 *    bare-name disambiguation of `resolveSiblingFile` included).
 * 2. `scopeContext` — the files ASSIGNED to the worker: the grounding context
 *    of a report that cites NO file (SA4E-445, live r21: a verifier that
 *    REFUTES a finding usually names the symbol + the line but not the path ⇒
 *    the host used to stamp `[SYSTEM-CHECK UNVERIFIED — not found: …]` on a
 *    CORRECT refutation). The context is a FALLBACK, never a bypass: a cited
 *    file that does not exist still fails.
 */
import { fileExists, filePathOf, resolveSiblingFile } from './finding-verify-scan.js';
import type { CitationCheck } from './finding-verify-types.js';

/**
 * Check every cited file and return the ones that exist.
 *
 * SA4E-445 vá 4 (P0, mục 1c) — the SECOND pass disambiguates a BARE name:
 * a worker that cited `types.ts:21-25` after reading
 * `backend/src/modules/pega/semantic/types.ts` got `not found: types.ts`
 * (the bare name exists in MANY folders ⇒ the resolver stays ambiguous by
 * design). The folder of the files that DID resolve is the context that
 * disambiguates it — the citation is then checked in that file.
 */
export function checkFiles(checks: CitationCheck[], workspaceRoot: string, files: string[]): string[] {
  const existing: string[] = [];
  const pending: string[] = [];
  for (const f of files) {
    const ok = fileExists(workspaceRoot, f);
    checks.push({ kind: 'file', ref: f, found: ok });
    if (ok) existing.push(f); else pending.push(f);
  }
  for (const name of pending) {
    const rel = resolveSiblingFile(workspaceRoot, name, existing);
    if (!rel) continue;
    const check = checks.find((c) => c.kind === 'file' && c.ref === name);
    if (check) check.found = true;
    existing.push(rel);
  }
  return existing;
}

/**
 * The grounding context of a report that cites NO file: the files the worker
 * was ASSIGNED (they exist by construction).
 */
export function scopeContext(root: string, scopeFiles: readonly string[]): string[] {
  const out: string[] = [];
  for (const rel of scopeFiles) {
    if (filePathOf(root, rel)) out.push(rel);
  }
  return out;
}
