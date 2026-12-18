/**
 * SA4E-445 r25 (F1) — the SELF-CORRECTING rejections of `submit_finding`.
 *
 * THE MEASURED DEFECT (the live E2E run `preuat-qwen16k-r24`, worker
 * `34cff0e0`): the worker quoted a 10-line range (594 chars) and the host
 * replied "quoted_code must be ≤ 400 characters … quote only the 3–6 decisive
 * lines". The worker then narrowed the QUOTE but kept the 10-line RANGE ⇒ the
 * 2nd attempt was rejected again ("quoted_code does not match actual lines
 * 25-34"); the 3rd attempt repeated the 1st ⇒ the doom-loop guard aborted the
 * turn and the whole scope shipped UNVERIFIED prose.
 *
 * THE ROOT CAUSE: the tool contract (quote ≤ 400 chars AND the cited range
 * must equal the quoted lines) was UNSATISFIABLE unless the model already
 * knew it had to narrow `start_line`/`end_line` as well — and NEITHER
 * rejection said so.
 *
 * THE FIX (MESSAGES ONLY — the verification itself is UNCHANGED): every
 * rejection now names the ACTION, and the mismatch rejection carries the REAL
 * source of the cited range (read from disk) so the model can copy a valid
 * CONTIGUOUS excerpt in ONE step.
 *
 * Every proof below is REVERT-PROOF: undoing the fix fails the test.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildSubmitFindingTool } from '../peer/submit-finding-tool.js';
import { STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS as MAXQ } from '../peer/models/structured-finding.js';

const SCOPE = 'e2e/src/screenplay/interactions';
const FILE = `${SCOPE}/WaitForText.ts`;

/** The REAL source of the fixture (the shape of the golden bug). */
const BODY = [
  'export async function waitForText(actor: Actor, question: Question): Promise<string> {',
  '  const deadline = Date.now() + POLL_TIMEOUT_MS;',
  '  const browser = browserOf(actor);',
  '  try {',
  '    let latest: string = await actor.answer(question);',
  '    while (Date.now() < deadline) {',
  '      latest = await actor.answer(question);',
  '    }',
  '    return latest;',
  '  } finally {',
  '    await browser.close();',
  '  }',
  '}',
].join('\n');

/** A hermetic workspace with the scope folder + ONE real source file. */
function workspace(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r25-'));
  fs.mkdirSync(path.join(root, SCOPE), { recursive: true });
  fs.writeFileSync(path.join(root, FILE), BODY, 'utf8');
  return root;
}

/** The `submit_finding` tool of ONE worker over the fixture workspace. */
function toolOf(root: string) {
  return buildSubmitFindingTool({
    workspaceRoot: root, parentTabId: 'p1', workerTabId: 'w1',
    role: 'qa-agent', assignedScope: SCOPE, round: 1,
  });
}

/** The text of a tool result (the rejection reason is shown verbatim). */
function textOf(result: { content?: Array<{ type?: string; text?: string }> }): string {
  return (result.content ?? []).map((b) => b.text ?? '').join('\n');
}

/** A finding payload over one file range. */
function finding(from: number, to: number, quote: string) {
  return {
    file_path: FILE, start_line: from, end_line: to, quoted_code: quote,
    severity: 'MEDIUM' as const,
    symptom: 'the first poll runs before the deadline check',
    root_cause: 'the deadline guard only exists inside the retry loop',
  };
}

describe('SA4E-445 r25 F1 — the too-long quoted_code rejection names the ACTION', () => {
  it('says to set start_line/end_line to exactly the lines you quote', async () => {
    const root = workspace();
    try {
      const res = await toolOf(root).execute('c1', finding(1, 12, 'x'.repeat(MAXQ + 1)));
      expect(res.isError).toBe(true);
      const text = textOf(res);
      expect(text).toContain(`quoted_code must be ≤ ${MAXQ} characters`);
      // THE r24 MISS: the model narrowed the quote but NOT the range.
      expect(text).toContain('set start_line/end_line to exactly the lines you quote');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('keeps the size limit itself (the verification is NOT relaxed)', async () => {
    const root = workspace();
    try {
      const res = await toolOf(root).execute('c2', finding(1, 12, 'x'.repeat(MAXQ + 1)));
      expect(res.isError).toBe(true);
      expect(textOf(res)).toContain(`quoted_code must be ≤ ${MAXQ} characters`);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('SA4E-445 r25 F1 — the mismatch rejection carries the REAL source', () => {
  it('shows the real lines of the cited range (the model can copy them)', async () => {
    const root = workspace();
    try {
      const res = await toolOf(root).execute('c3', finding(3, 4, 'const totally_absent_line = 999;'));
      expect(res.isError).toBe(true);
      const text = textOf(res);
      expect(text).toContain('does not match actual lines 3-4');
      // THE REAL SOURCE of the cited range (read from disk).
      expect(text).toContain('const browser = browserOf(actor);');
      expect(text).toContain('try {');
      // THE ACTION: a CONTIGUOUS excerpt + the range must point at it.
      expect(text).toContain('Quote a CONTIGUOUS excerpt of these lines');
      expect(text).toContain('set start_line/end_line to it');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('the old "Actual snippet starts with" preview is GONE (it was not copyable)', async () => {
    const root = workspace();
    try {
      const res = await toolOf(root).execute('c4', finding(3, 4, 'const totally_absent_line = 999;'));
      expect(textOf(res)).not.toContain('Actual snippet starts with');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('a CONTIGUOUS excerpt of the cited range is ACCEPTED (the hint is truthful)', async () => {
    const root = workspace();
    try {
      const res = await toolOf(root).execute('c5', finding(3, 4, 'const browser = browserOf(actor);\ntry {'));
      expect(res.isError).toBeFalsy();
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
