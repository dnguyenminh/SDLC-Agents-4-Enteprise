/**
 * SA4E-445 — PHẦN 9, `CC1..CC2` — the worker writes its OWN conclusions.
 *
 * LIVE EVIDENCE (session `72211979`, tab `4072cc67`):
 *   The compaction block took the worker's conclusions from
 *   `input.thinking?.trim().slice(0, 200)` — the FIRST 200 chars of the
 *   accumulated thinking buffer, i.e. the OPENING PREAMBLE. The analysis
 *   (9.358 chars) sat in the MIDDLE of the buffer and was thrown away:
 *
 *       Decisions
 *       - Let me start by exploring my scope. I have pre-fetched module context
 *       - e2e/src/screenplay/interactions/WaitForText.ts
 *       - e          ← ← ← the line was cut IN HALF
 *
 *   6/6 workers shipped a block whose `Decisions` was a preamble and whose
 *   `Important Context` was `(none yet)`.
 */
import { describe, it, expect } from 'vitest';
import {
  parseConclusions, parseConclusionLine, WORKER_CONCLUSION_DIRECTIVE,
} from '../peer/models/worker-conclusion.js';
import { verifyConclusions } from '../peer/worker-conclusion-verify.js';
import {
  buildDecisionsSection, buildImportantContextSection, packLines, MAX_DECISIONS_CHARS,
} from '../peer/worker-compaction-block-content.js';
import { makeFixture, findingLine, FIXTURE_FILE } from './helpers/sa4e-445-cc-fixtures.js';

describe('SA4E-445 CC1 — the conclusion parser', () => {
  it('parses a FINDING line with its citation', () => {
    const c = parseConclusionLine(findingLine(2, 'the value is hard-coded'));
    expect(c?.kind).toBe('FINDING');
    expect(c?.file_path).toBe(FIXTURE_FILE);
    expect(c?.line).toBe(2);
    expect(c?.text).toBe('the value is hard-coded');
  });

  it('parses a DECISION line', () => {
    const c = parseConclusionLine(`DECISION: ${FIXTURE_FILE}:1 — the export is the only entry point`);
    expect(c?.kind).toBe('DECISION');
    expect(c?.line).toBe(1);
  });

  it('REJECTS a line without a file:line citation (an uncited claim is never trusted)', () => {
    expect(parseConclusionLine('FINDING: everything is broken')).toBeUndefined();
    expect(parseConclusionLine('just some prose')).toBeUndefined();
  });

  it('keeps EVERY conclusion of a text, in the order the worker wrote them', () => {
    const text = [findingLine(1, 'first'), findingLine(2, 'second'), findingLine(3, 'third')].join('\n');
    expect(parseConclusions(text).map((c) => c.text)).toEqual(['first', 'second', 'third']);
  });

  it('keeps the conclusion lines IN the report (the report is lossless)', () => {
    const report = `Report intro\n${findingLine(2, 'the defect')}\nReport body`;
    expect(report).toContain('FINDING:');
    expect(parseConclusions(report)).toHaveLength(1);
  });
});

describe('SA4E-445 CC2 — the host verifies a conclusion against the disk', () => {
  it('grounds a conclusion whose file+line exist AND were read', () => {
    const fx = makeFixture({ start: 1, end: 3 });
    try {
      const verdicts = verifyConclusions(fx.sessionId, fx.root, parseConclusions(findingLine(2)));
      expect(verdicts[0].grounded).toBe(true);
    } finally { fx.cleanup(); }
  });

  it('rejects a conclusion whose file does not exist on disk', () => {
    const fx = makeFixture({ start: 1, end: 3 });
    try {
      const bad = parseConclusionLine('FINDING: src/does-not-exist.ts:2 — invented path');
      const verdicts = verifyConclusions(fx.sessionId, fx.root, bad ? [bad] : []);
      expect(verdicts[0].grounded).toBe(false);
      expect(verdicts[0].reason).toBe('file-missing');
    } finally { fx.cleanup(); }
  });

  it('rejects a conclusion about a line the worker NEVER read', () => {
    const fx = makeFixture({ start: 1, end: 1 });
    try {
      const verdicts = verifyConclusions(fx.sessionId, fx.root, parseConclusions(findingLine(3)));
      expect(verdicts[0].grounded).toBe(false);
      expect(verdicts[0].reason).toBe('not-read');
    } finally { fx.cleanup(); }
  });

  it('rejects a conclusion that cites a comment/blank line', () => {
    const fx = makeFixture({ start: 1, end: 3 });
    try {
      const verdicts = verifyConclusions(fx.sessionId, fx.root, parseConclusions(findingLine(9)));
      expect(verdicts[0].grounded).toBe(false);
      expect(verdicts[0].reason).toBe('line-out-of-range');
    } finally { fx.cleanup(); }
  });
});

describe('SA4E-445 CC2 — the block packs WHOLE items, never half a line', () => {
  it('drops a conclusion that does not fit instead of cutting it', () => {
    const fx = makeFixture({ start: 1, end: 3 });
    try {
      const verdicts = verifyConclusions(fx.sessionId, fx.root, parseConclusions([
        findingLine(1, 'a'.repeat(300)), findingLine(2, 'the second conclusion'),
      ].join('\n')));
      const section = buildDecisionsSection(verdicts);
      expect(section).toContain('the second conclusion');
      expect(section.length).toBeLessThanOrEqual(MAX_DECISIONS_CHARS + 200);
      expect(section.endsWith('a')).toBe(false);
    } finally { fx.cleanup(); }
  });

  it('never emits a line that ends mid-word (the `- e` regression)', () => {
    const lines = packLines(['x'.repeat(MAX_DECISIONS_CHARS - 5), 'short'], MAX_DECISIONS_CHARS);
    expect(lines).toHaveLength(1);
    expect(lines[0].endsWith('x')).toBe(true);
  });

  it('renders the Important Context from the host-verified findings', () => {
    const section = buildImportantContextSection([
      { file_path: 'a.ts', start_line: 3, end_line: 5, symptom: 'the guard never fires' },
    ] as never);
    expect(section).toBe('a.ts:3-5 — the guard never fires');
  });

  it('is honest when there is nothing (never a fabricated conclusion)', () => {
    expect(buildImportantContextSection([])).toBe('(none yet)');
    expect(buildDecisionsSection([])).toBe('(none yet)');
  });
});

describe('SA4E-445 CC1 — the prompt asks for conclusions WITHOUT a length cap', () => {
  it('asks for one structured line per conclusion', () => {
    expect(WORKER_CONCLUSION_DIRECTIVE).toContain('FINDING:');
    expect(WORKER_CONCLUSION_DIRECTIVE).toContain('DECISION:');
  });

  it('imposes NO character limit on the model (the HOST owns the budget)', () => {
    expect(WORKER_CONCLUSION_DIRECTIVE).not.toMatch(/\d+\s*chars/);
    expect(WORKER_CONCLUSION_DIRECTIVE).not.toMatch(/≤\s*\d+/);
  });
});
