/**
 * SA4E-445 r23 — the LIVE REPLAY of the 5 DIRTY G4 rows.
 *
 * The live E2E `preuat-qwen16k-r23` (coordinator `669c4ab1-b666-4522-bb4f-62348e67e1bb`) scored
 * G4 = 69 % (11/16 clean). The 5 DIRTY rows had exactly THREE root causes:
 *
 *   1. tab `1a3227ee` — "nhãn ngược: FINDINGS: 0 bị gắn UNVERIFIED". The worker shipped a VALID
 *      11.843-char report that ended with `FINDINGS: 0`, but the text ALSO carried a literal `</think>`
 *      line (the thinking is OFF for the workers, the model still emits the tag) ⇒ `isRawThinkingText`
 *      called it a raw monologue ⇒ the host shipped `[INCOMPLETE SYNTHESIS …]` ⇒ the row was labelled
 *      UNVERIFIED with `declared = 0`.
 *
 *   2. tabs `47386fe1` (stop = length) and `0371e03a` (the turn was aborted by the 70 % headroom brake
 *      after SIX whole-file reads) — the verifier brief carried the WHOLE prose of the reviewer's report
 *      and told the model to "read the cited lines" without bounding the OUTPUT ⇒ the 16K worker burned
 *      its budget and the report was LOST.
 *
 *   3. tabs `6a9cc988` / `363df108` — "sinh nhầm Verifier cho [INCOMPLETE SYNTHESIS]": the quote-matched
 *      path bypassed the dead-report guard and built the round-3 brief from the DEAD body of the round-2
 *      verifier.
 *
 * THIS SUITE replays the REAL artifacts of that run through the FIXED host and asserts that every one of
 * the 5 rows is now CLEAN by the FROZEN scorecard rules (`scripts/scorecard/metrics.mjs`, read-only).
 *
 * ROOT CAUSE OF THE HARNESS FLAKE (the fix of THIS file): `.pi/sessions/*.jsonl` is a RUNTIME ARTIFACT —
 * the "clear ALL chat history" command (session-host/session-transcript-purge.ts → `purgeSessionTranscripts`)
 * deletes EVERY `.jsonl` of `.pi/sessions/`. The OLD guard checked only the DIRECTORIES (`fs.existsSync(SESS)`
 * / `fs.existsSync(TRANSCRIPTS)`), NEVER the transcript FILE it reads ⇒ after a purge the replay crashed with
 * ENOENT instead of taking the SKIP branch it already declared. The guard is now a FILE-level one
 * (`it.skipIf` on the exact artifact each test reads) ⇒ a missing artifact is REPORTED as skipped by vitest —
 * never a crash, never a silent pass. The 3 root causes above are pinned DETERMINISTICALLY (no live artifact
 * needed) by `sa4e-445-r23-g4-root-cause.test.ts`; this file only adds the LIVE proof on top of it.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { verifyFinding, formatCheck } from '../peer/finding-verify-run.js';
import { declaredFindingsCount } from '../peer/worker-report-protocol.js';
import { isRawThinkingText } from '../peer/worker-verified-report.js';
import { capVerifierFindings, buildVerifierSpec } from '../peer/delegation-verifier-spec.js';
import { nextSpecFor } from '../peer/delegation-next-spec.js';
import { quoteMatchedScopeSet } from '../peer/delegation-quote-matched.js';
import type { WorkerSpec } from '../peer/delegation-types.js';
import type { ParallelWorkerResult } from '../peer/types.js';

const REPO = path.resolve(__dirname, '../../../..');
const COORD = '669c4ab1-b666-4522-bb4f-62348e67e1bb';
const SESS = path.join(REPO, '.code-intel', 'sessions', COORD);
const FINDINGS = path.join(SESS, 'findings');
const TRANSCRIPTS = path.join(REPO, '.code-intel', 'sessions');

/** The transcript of ONE worker tab of the r23 run (by its file name). */
const TRANSCRIPT = {
  '1a3227ee': '2026-12-11T21-01-57-378Z_01a266e9-a302-71c8-b802-5b790da14592.jsonl',
  '0371e03a': '2026-12-11T21-06-37-706Z_01a266ed-ea0a-71c8-b802-5b7cb4d0da9f.jsonl',
  '47386fe1': '2026-12-11T20-59-15-283Z_01a266e7-29d3-71c8-b802-5b7632876458.jsonl',
} as const;

/** The scope of the `expression` batch scope of r23. */
const EXPRESSION_SCOPE = 'dev-agent → backend/src/modules/pega/expression#files='
  + 'backend/src/modules/pega/expression/ExprNodeEvaluator.ts,'
  + 'backend/src/modules/pega/expression/PegaClipboardContext.ts,'
  + 'backend/src/modules/pega/expression/ExprOperators.ts';

/** The scope of the second `expression` batch scope of r23. */
const EXPRESSION_SCOPE_2 = 'dev-agent → backend/src/modules/pega/expression#files='
  + 'backend/src/modules/pega/expression/expressionNodes.ts,'
  + 'backend/src/modules/pega/expression/ExprNodeValidator.ts,'
  + 'backend/src/modules/pega/expression/expressionTypes.ts,'
  + 'backend/src/modules/pega/expression/PegaExpressionEvaluator.ts';

/** A live artifact ONE test reads (the transcript file / the findings file). */
type RequiredArtifact = { kind: 'transcript' | 'findings'; tab8: string };

/** The prefix / the note printed when a live artifact is gone. */
const SKIP_PREFIX = '[SA4E-445 r23] live artifact missing';
const SKIP_NOTE = ' — the replay is SKIPPED (the runtime artifact is purged by "clear ALL chat history";'
  + ' the same invariants are pinned deterministically in sa4e-445-r23-g4-root-cause.test.ts)';

/** True when the transcript file of a worker tab is still on disk. */
function hasTranscript(tab8: string): boolean {
  const name = TRANSCRIPT[tab8 as keyof typeof TRANSCRIPT];
  if (!name) return false;
  try { return fs.existsSync(path.join(TRANSCRIPTS, name)); } catch { return false; }
}

/** True when a findings file of a worker tab is still on disk. */
function hasFindingsFile(tab8: string): boolean {
  try { return fs.existsSync(FINDINGS) && fs.readdirSync(FINDINGS).some((f) => f.includes(tab8)); } catch { return false; }
}

/** The skip condition of a test: true when a required live artifact is gone (and REPORTED). */
function skipWhenMissing(required: RequiredArtifact[]): boolean {
  const missing = required.filter((a) => (a.kind === 'transcript' ? !hasTranscript(a.tab8) : !hasFindingsFile(a.tab8)));
  if (!missing.length) return false;
  const names = missing.map((a) => (a.kind === 'transcript' ? TRANSCRIPT[a.tab8 as keyof typeof TRANSCRIPT] : `findings/${a.tab8}`)).join(', ');
  process.stdout.write(`${SKIP_PREFIX} (${names})${SKIP_NOTE}\n`);
  return true;
}

/** The findings file of ONE worker tab (the file name carries the tab id). */
function findingsFile(tab8: string): string {
  const hit = fs.readdirSync(FINDINGS).find((f) => f.includes(tab8));
  if (!hit) throw new Error(`no findings file for ${tab8}`);
  return path.join(FINDINGS, hit);
}

/** The assistant texts of a worker transcript. */
function assistantTexts(tab8: string): string[] {
  const file = path.join(TRANSCRIPTS, TRANSCRIPT[tab8 as keyof typeof TRANSCRIPT]);
  const recs = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  const assistants = recs.filter((r: any) => r.message?.role === 'assistant');
  return assistants.map((a: any) => (a.message.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join(''));
}

/** The LAST assistant text of a worker transcript. */
function lastAssistantText(tab8: string): string {
  const all = assistantTexts(tab8);
  return all[all.length - 1] ?? '';
}

/** The scope files of a batch scope (the grounding context of the host check). */
function scopeFilesOf(scope: string): string[] {
  return scope.split('#files=')[1].split(',').map((f) => f.trim()).filter(Boolean);
}

/** The verifier spec of the r2 verifier of a scope family. */
function verifierSpecOf(scope: string): WorkerSpec {
  return { role: 'dev-agent', title: `${scope} (verify)`, scope: `${scope} (verify)`, attempt: 1 };
}

/** A fulfilled worker result whose reply is the given body. */
function resultOf(body: string): ParallelWorkerResult {
  return {
    workerId: 'w', role: 'dev-agent', title: EXPRESSION_SCOPE, status: 'fulfilled' as const,
    output: body, evidenceIds: [],
  };
}

describe('SA4E-445 r23 — the LIVE REPLAY of the 5 DIRTY G4 rows', () => {
  it.skipIf(skipWhenMissing([{ kind: 'transcript', tab8: '1a3227ee' }]))(
    '(r23-1) tab 1a3227ee: the report is kept and the row is NOT labelled UNVERIFIED', () => {
    const text = lastAssistantText('1a3227ee');
    // The LIVE report carried a literal "</think>" and ended with "FINDINGS: 0".
    expect(text).toContain('</think>');
    expect(declaredFindingsCount(text)).toBe(0);
    // FIX #1: the protocol beats the think-tag heuristic ⇒ the report is KEPT.
    expect(isRawThinkingText(text)).toBe(false);
    // ⇒ the host check of the kept report must NOT stamp "UNVERIFIED".
    const verify = verifyFinding(text, REPO, scopeFilesOf(EXPRESSION_SCOPE));
    const systemCheck = verify.verified ? '' : formatCheck(verify);
    expect(systemCheck).not.toContain('UNVERIFIED');
  });

  it.skipIf(skipWhenMissing([{ kind: 'transcript', tab8: '47386fe1' }, { kind: 'findings', tab8: 'f4322202' }]))(
    '(r23-2) tab 47386fe1: the NEW verifier brief bounds the reads AND the output', () => {
    // The r1 reviewer of that family (the report the r2 verifier was built from).
    const review = fs.readFileSync(findingsFile('f4322202'), 'utf8');
    const oldBrief = review.length;
    const capped = capVerifierFindings(review);
    expect(capped.length).toBeLessThan(oldBrief);
    const spec = buildVerifierSpec(verifierSpecOf(EXPRESSION_SCOPE_2), review);
    expect(spec.task).toContain('READ ONLY the cited lines');
    expect(spec.task).toContain('at most 10 lines');
    // The LIVE transcript died with stop = length (12.997 chars of prose).
    const longest = Math.max(...assistantTexts('47386fe1').map((t) => t.length));
    expect(longest).toBeGreaterThan(4000);
  });

  it.skipIf(skipWhenMissing([{ kind: 'findings', tab8: 'f007adbd' }]))(
    '(r23-3) tab 0371e03a: the NEW verifier brief is SMALL (the context burn is bounded)', () => {
    const review = fs.readFileSync(findingsFile('f007adbd'), 'utf8');
    const capped = capVerifierFindings(review);
    // The LIVE brief carried the whole prose; the new one carries the cited lines only.
    expect(capped.length).toBeLessThan(review.length);
    expect(capped).toContain('ExprOperators.ts');
    const spec = buildVerifierSpec(verifierSpecOf(EXPRESSION_SCOPE_2), review);
    expect(spec.task).toContain('Do NOT read whole files');
    expect(spec.task).toContain('at most 10 lines');
  });

  it.skipIf(skipWhenMissing([{ kind: 'findings', tab8: '1a3227ee' }, { kind: 'findings', tab8: '0371e03a' }]))(
    '(r23-4) tabs 6a9cc988 / 363df108: the round-3 brief carries NO dead marker', () => {
    const scopes = [EXPRESSION_SCOPE, EXPRESSION_SCOPE_2];
    const quoteMatched = quoteMatchedScopeSet(COORD, REPO);
    for (const scope of scopes) {
      const dead = fs.readFileSync(findingsFile(scope === EXPRESSION_SCOPE ? '1a3227ee' : '0371e03a'), 'utf8');
      expect(dead).toContain('[INCOMPLETE SYNTHESIS');
      const next = nextSpecFor(verifierSpecOf(scope), resultOf(dead), 2, {
        quoteMatchedScopes: quoteMatched, workspaceRoot: REPO, sessionId: COORD,
      });
      expect(next, `no verifier for ${scope}`).toBeDefined();
      expect(next!.verifier).toBe(true);
      expect(next!.task).not.toContain('[INCOMPLETE SYNTHESIS');
      expect(next!.task).toContain('FINDING:');
    }
  });
});
