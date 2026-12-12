// SA4E-445 vá 4 — MUTATION PROOF: revert each production fix and prove the
// new replay test FAILS (the test discriminates the pre-fix behaviour).
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const EXT = join(REPO, 'extension');

/** Run vitest for one test file; returns the exit code. */
function vitest(relTest) {
  const bin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const r = spawnSync(bin, ['vitest', 'run', relTest], {
    cwd: EXT, encoding: 'utf8', shell: true, timeout: 600000,
  });
  return {
    code: r.status ?? -1,
    out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `ERR:${r.error.message}` : ''}`,
  };
}

/** Apply a mutation, run the test, restore the original. */
function mutate(label, file, pairs, relTest) {
  const abs = join(REPO, file);
  const original = readFileSync(abs, 'utf8');
  let mutated = original;
  for (const [from, to] of pairs) {
    const hits = mutated.split(from).length - 1;
    if (hits !== 1) {
      console.log(`SKIP ${label}: anchor found ${hits}x (expected 1): ${from.slice(0, 60)}`);
      writeFileSync(abs, original, 'utf8');
      return;
    }
    mutated = mutated.replace(from, to);
  }
  writeFileSync(abs, mutated, 'utf8');
  let r;
  try { r = vitest(relTest); } finally { writeFileSync(abs, original, 'utf8'); }
  const failed = r.code !== 0;
  const summary = (r.out.match(/Tests\s+.*/) || [''])[0].trim();
  console.log(`${failed ? 'PROVEN' : 'NOT-PROVEN'} | ${label} | exit=${r.code} | ${summary}`);
}

/** The four new replay suites. */
const T1 = 'src/pi-workflow/__tests__/sa4e-445-uat-vong25-replay-fix1-headroom.test.ts';
const T2 = 'src/pi-workflow/__tests__/sa4e-445-uat-vong25-replay-fix2-scope-wiring.test.ts';
const T3 = 'src/pi-workflow/__tests__/sa4e-445-uat-vong25-replay-fix3-verdict-tokens.test.ts';
const T4 = 'src/pi-workflow/__tests__/sa4e-445-uat-vong25-replay-fix4-sibling-lines.test.ts';

// 1a — the context event measures the CHAT only (the payload is invisible).
mutate('bug1a transcript=>chat-only',
  'extension/src/pi-workflow/session-host/tool-feedback-headroom.ts',
  [['this.lastContextTokens = transcriptTokensOfMessages(messages);',
    'this.lastContextTokens = transcriptTokensOfMessages([]);']], T1);

// 1b — the accepted results of the turn are not counted.
mutate('bug1b inTurnAddedTokens ignored',
  'extension/src/pi-workflow/session-host/tool-feedback-headroom.ts',
  [['  addAccepted(tokens: number): void {\n    this.inTurnAddedTokens += tokens;\n  }',
    '  addAccepted(tokens: number): void {\n    void tokens;\n  }']], T1);

// 2 — the scope label renders the RAW scope (the dead-wired fix reverted).
mutate('bug2 raw scope label',
  'extension/src/pi-workflow/peer/delegation-scopes-plan.ts',
  [['export function formatScopeLabel(scope: string): string {\n  const batch = parseBatchScope(scope);\n  if (batch) {',
    'export function formatScopeLabel(scope: string): string {\n  const batch = parseBatchScope(scope);\n  if (false && batch) {']], T2);

// 3a — the FULL pre-fix verdict rule (case-insensitive tokens, no CORRECTED).
mutate('bug3a pre-fix verdict rule',
  'extension/src/pi-workflow/peer/worker-findings-status-states.ts',
  [
    ['const VERDICT_LINE_RE = /\\b(CONFIRMED|REFUTED|CORRECTED)\\b/;',
      'const VERDICT_LINE_RE = /\\b(CONFIRMED|REFUTED|CORRECTED)\\b/i;'],
    ['const REFUTED_RE = /\\bREFUTED\\b/;', 'const REFUTED_RE = /\\bREFUTED\\b/i;'],
    ['const CONFIRMED_RE = /\\bCONFIRMED\\b/;', 'const CONFIRMED_RE = /\\bCONFIRMED\\b/i;'],
    ['const CORRECTED_RE = /\\bCORRECTED\\b/;', 'const CORRECTED_RE = /\\bCORRECTED\\b/i;'],
  ], T3);

// 3b — CORRECTED does not cancel the refutation.
mutate('bug3b CORRECTED ignored',
  'extension/src/pi-workflow/peer/worker-findings-status-states.ts',
  [['const CORRECTED_RE = /\\bCORRECTED\\b/;',
    'const CORRECTED_RE = /\\bCORRECTED_NEVER\\b/;']], T3);

// 3c — the refutation demands the sentinel FINDINGS: 0.
mutate('bug3c FINDINGS:0 required',
  'extension/src/pi-workflow/peer/finding-verify-verdict.ts',
  [['  return !CONFIRMED_RE.test(text);',
    '  return !CONFIRMED_RE.test(text) && /FINDINGS:\\s*0\\b/i.test(text);']], T3);

// 4 — the sibling fallback is skipped in the line checks.
mutate('bug4 no sibling fallback',
  'extension/src/pi-workflow/peer/finding-cite-path.ts',
  [['  const sibling = resolveSiblingFile(root, rel, siblings);',
    '  const sibling = undefined;']], T4);
