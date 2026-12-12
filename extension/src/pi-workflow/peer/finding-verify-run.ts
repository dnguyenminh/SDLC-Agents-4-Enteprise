/**
 * SA4E-445 Bug #5 — SYSTEM-level verify-by-reference for worker findings.
 *
 * A worker (or its round-2 "verify" pass) can hallucinate a finding that
 * cites a file/function which does not exist — and `worker_findings_recall`
 * used to return exactly what the model wrote, so the coordinator could tag
 * it [CONFIRMED]. This module re-checks every citation against the REAL
 * workspace with the filesystem (the system's own grep, never a model).
 *
 * The citation parsing lives in finding-citations.ts, the line-level checks
 * (bounds + content) in finding-line-content.ts, the quoted-span matching in
 * source-matcher.ts — one parser, one verdict, shared by every caller.
 * Round-mismatch detection lives in finding-round-conflict.ts.
 */
import { extractCitations } from './finding-citations.js';
import { stripCrossValidationBlock } from './worker-report-shape.js';
import { checkLineBounds, checkLineContent } from './finding-line-content.js';
import { declaresNoFindings, isRefutedReport } from './finding-verify-verdict.js';
import { SCAN_BUDGET, symbolFound, symbolInCitedFiles } from './finding-verify-scan.js';
import { checkFiles, scopeContext } from './finding-verify-context.js';
import { TRIP_MARKERS } from './failure-category.js';
import type { CitationCheck, FindingVerification } from './finding-verify-types.js';

/** Everything the symbol checks need from the finding's citations. */
interface SymbolCheckContext {
  root: string;
  files: string[];
  symbols: string[];
  existing: string[];
}

/**
 * SA4E-445 BB6 — the entry is the RAW THINKING FALLBACK (or a trip banner).
 *
 * LIVE EVIDENCE (session `75098fd8`): the fallback text (`#651345`), the raw
 * `<think>` (`#651233`) and the `FINDINGS: 0` reports (`#651374`,
 * `#651423`) were all stamped `[SYSTEM-CHECK VERIFIED]` — the coordinator
 * then reported 4 "verified bugs" that did not exist.
 *
 * SA4E-445 PHẦN 18 (`Q1`): the trip markers come from the ONE canonical
 * registry (`failure-category.ts` → `TRIP_MARKERS`, the tokens of the guard
 * banners of `repetitive-guard-doom.ts` + `failure-class-tracker.ts`). The
 * old hard-coded subset knew only 3 of the 7 trip reasons, so the banner of
 * a DEAD worker (`REPETITIVE_TOOL_FAILURE`) passed the citation check and
 * was published as `[SYSTEM-CHECK VERIFIED]`.
 *
 * SA4E-445 PHẦN 19 (`KK4`): the INCOMPLETE SYNTHESIS report is a DEAD worker
 * too — it lists the files it read (`FILES READ (verified on disk): …`) but
 * never concluded anything. Those file names made the citation check pass, so
 * the index row said `verified: true` for a report that contains NO finding.
 */
function isUnstructuredFallback(text: string): boolean {
  if (/^\s*\[UNSTRUCTURED THINKING FALLBACK/i.test(text)) return true;
  if (/^\s*\[INCOMPLETE SYNTHESIS/i.test(text)) return true;
  if (/UNSTRUCTURED_THINKING_HEADER/i.test(text)) return true;
  return hasTripMarker(text);
}

/**
 * SA4E-445 Q1 — a guard TRIP banner (any canonical marker, ANYWHERE in the text).
 *
 * The marker list is the ONE registry in failure-category.ts (no second regex
 * family). The old hard-coded subset knew only 3 of the 7 trip reasons, so the
 * banner of a DEAD worker (`REPETITIVE_TOOL_FAILURE`) passed the citation check
 * and was published as `[SYSTEM-CHECK VERIFIED]`.
 *
 * The marker is searched in the WHOLE text (not only at the start): the banner
 * can follow the worker's last sentence ("Đã dừng. ⚠️ …").
 */
function hasTripMarker(text: string): boolean {
  return TRIP_MARKERS.some((marker) => text.includes(marker));
}

/** SA4E-445 W3/V1: the verdict from the checks (a refuted report only needs a real file). */
function computeVerified(checks: CitationCheck[], existing: string[], refuted: boolean): boolean {
  if (refuted) {
    const fileAndLine = checks.filter((c) => c.kind === 'file' || c.kind === 'line');
    return existing.length > 0 && fileAndLine.every((c) => c.found || !existing.includes(c.ref));
  }
  // SA4E-445 V1 (revised): a misattributed code symbol (real symbol, WRONG
  // file) MUST fail — `looksLikeCodeSymbol` already filters prose/tool tokens,
  // so a real symbol check is safe to include in the verdict.
  return checks.length > 0 && checks.every((c) => c.found);
}

/**
 * Verify EVERY citation of one finding against the real workspace.
 * No citation at all → unverified (nothing to confirm by reference).
 *
 * SA4E-445 (live r21) — the SCOPE FILES are the grounding context of a report
 * that cites NO file: a verifier that REFUTES a finding usually names the
 * symbol and the line but not the path ⇒ the old host had no real file to
 * ground the refutation ⇒ it stamped `[SYSTEM-CHECK UNVERIFIED — not found: …]`
 * on a CORRECT refutation (the r21 worker `2cda1669` was counted as DIRTY).
 * The scope files change NOTHING for a report that cites a file: a cited file
 * that does not exist still fails (the context is a fallback, never a bypass).
 *
 * @param text - Finding text as stored by the worker
 * @param workspaceRoot - Coordinator workspace (repo root)
 * @param scopeFiles - The files ASSIGNED to the worker (the grounding context)
 */
export function verifyFinding(
  text: string, workspaceRoot: string, scopeFiles: readonly string[] = [],
): FindingVerification {
  // SA4E-445 W3: strip cross-validation noise before checking.
  const cleanText = stripCrossValidationBlock(text ?? '');
  // SA4E-445 BB6: the raw thinking fallback is NEVER a finding.
  if (isUnstructuredFallback(cleanText)) {
    return { verified: false, checks: [], reason: 'unstructured-fallback' };
  }
  const { files, symbols } = extractCitations(cleanText);
  const checks: CitationCheck[] = [];
  const existing = checkFiles(checks, workspaceRoot, files);
  checkSymbols(checks, { root: workspaceRoot, files, symbols, existing });
  // SA4E-445 vá 4 (P2): the line checks get the RESOLVED files — a bare name
  // (`types.ts`) is disambiguated by the folder of the files that resolved.
  checkBounds(checks, cleanText, workspaceRoot, existing);
  checkContent(checks, cleanText, workspaceRoot, existing);
  const noFindings = declaresNoFindings(cleanText);
  const context = existing.length > 0 ? existing : scopeContext(workspaceRoot, scopeFiles);
  const verified = !noFindings && computeVerified(checks, context, isRefutedReport(cleanText));
  return { verified, checks, ...(noFindings ? { noFindings: true } : {}) };
}

/**
 * Check every cited file and return the ones that exist.
 *
 * SA4E-445 vá 4 (P0, mục 1c) — the SECOND pass disambiguates a BARE name:
 * a worker that cited `types.ts:21-25` after reading
 * `backend/src/modules/pega/semantic/types.ts` got `not found: types.ts`
 * (the bare name exists in MANY folders ⇒ the resolver stays ambiguous by
 * design). The folder of the files that DID resolve is the context that
 * disambiguates it — the citation is then checked in that file.
 *
 * The implementation lives in `finding-verify-context.ts` (the file ≤ 200
 * lines standard) — this module keeps the VERDICT, that one the FILE CONTEXT.
 */

/** Check every cited symbol (strictly inside the cited files when both exist). */
function checkSymbols(checks: CitationCheck[], ctx: SymbolCheckContext): void {
  // SA4E-445 hardening: when the finding cites BOTH a file and a symbol, the
  // symbol must exist in one of the CITED files. The old workspace-wide grep
  // let a misattributed symbol (real symbol, wrong file — e.g. getJwtSecret
  // attributed to McpConfigService.ts when it lives in admin/db/jwt.ts) pass.
  const strict = ctx.files.length > 0 && ctx.symbols.length > 0;
  const budget = { left: SCAN_BUDGET };
  for (const s of ctx.symbols) {
    const found = strict
      ? symbolInCitedFiles(ctx.root, s, ctx.existing)
      : symbolFound(ctx.root, s, ctx.existing, budget);
    checks.push({ kind: 'symbol', ref: s, found });
  }
}

/** Append the cited line-range bounds checks. */
function checkBounds(
  checks: CitationCheck[], text: string, workspaceRoot: string, siblings: readonly string[] = [],
): void {
  for (const c of checkLineBounds(text, workspaceRoot, siblings)) {
    checks.push({ kind: 'file', ref: c.ref, found: c.found });
  }
}

/** Append the cited line-range content checks (drifted citations). */
function checkContent(
  checks: CitationCheck[], text: string, workspaceRoot: string, siblings: readonly string[] = [],
): void {
  // SA4E-445 fix #5: the cited line range must contain the evidence the
  // finding quotes — a drifted citation (the code moved) used to pass.
  for (const c of checkLineContent(text, workspaceRoot, siblings)) {
    checks.push({ kind: 'line', ref: c.ref, found: c.found, reason: c.reason });
  }
}

/** Marker appended to a recalled row so the coordinator sees the SYSTEM verdict. */
export function formatCheck(v: FindingVerification): string {
  if (v.reason === 'unstructured-fallback') {
    return '[SYSTEM-CHECK UNVERIFIED — unstructured thinking fallback; NOT a verified finding]';
  }
  if (v.noFindings) {
    return '[SYSTEM-CHECK NO-FINDINGS — worker reported 0 defects]';
  }
  if (v.verified) return '[SYSTEM-CHECK VERIFIED — cited file/symbol exists in the workspace]';
  if (v.checks.length === 0) return '[SYSTEM-CHECK UNVERIFIED — no file:symbol citation to check]';
  const missing = v.checks.filter((c) => !c.found && c.kind !== 'line').slice(0, 3).map((c) => c.ref);
  const drift = v.checks.find((c) => !c.found && c.kind === 'line');
  const parts: string[] = [];
  if (missing.length > 0) parts.push(`not found: ${missing.join(', ')}`);
  if (drift?.reason) parts.push(`cited line does not match the claim: ${drift.reason}`);
  return `[SYSTEM-CHECK UNVERIFIED — ${parts.join('; ')}]`;
}
