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
 *
 * SA4E-445 — this file is now a thin FACADE: the implementation was split into
 * cohesive modules so every file stays inside the repo standard
 * (≤200 lines/file, ≤20 lines/function). The public API is UNCHANGED — every
 * caller keeps importing from `finding-verify.js`.
 *
 * - finding-verify-types.ts — the check + verification result types
 * - finding-verify-scan.ts  — the bounded workspace scan of the citations
 * - finding-verify-run.ts   — the verification verdict + the recall marker
 */
export { verifyFinding, formatCheck } from './finding-verify-run.js';
export type { CitationCheck, FindingVerification } from './finding-verify-types.js';
export { extractCitations, refsOf } from './finding-citations.js';
