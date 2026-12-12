/**
 * SA4E-445 — the REPLAY of the THREE REAL golden findings (the G3 benchmark).
 *
 * WHY THIS FILE EXISTS: the live E2E run `r18` scored G2=0 / G3=25 because
 * NO real finding survived the host check — the host DOWNGRADED defects the
 * workers had really found. The SAME model produced findings for all three
 * golden bugs on 2026-12-03 (the raw worker texts are stored in
 * `documents/SA4E-445/evidence/tier1/bug-probe/p19-bug-probe2.out.txt`,
 * lines 109/111/115).
 *
 * TWO HOST DEFECTS killed them:
 *   P0-1 — the worker quoted a SEMANTIC SHORTHAND (`Object.keys(json).filter(py|px)`)
 *          while the source reads
 *          `Object.keys(json).filter(k => k.startsWith('py') || k.startsWith('px'))`
 *          ⇒ the literal anchor existed nowhere ⇒ the citation was called
 *          FABRICATED ⇒ the REAL defect was dropped;
 *   P0-2 — `extractCitations()` treats every backticked DOTTED token as a
 *          workspace symbol ⇒ `Object.keys`, `Number.MAX_SAFE_INTEGER`, `NaN`
 *          were "not found in the repository" ⇒ the REAL finding was dropped.
 *
 * The negative cases are part of the proof: the drift check must keep
 * catching a DRIFTED and a FABRICATED citation, and an invented workspace
 * symbol must keep failing.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { extractCitations } from '../peer/finding-citations.js';
import { formatCheck, verifyFinding } from '../peer/finding-verify.js';
import { matchesShorthand } from '../peer/source-matcher-subsequence.js';

/** The repo root — the cited files of the golden findings are REAL files. */
const REPO = path.resolve(__dirname, '../../../../');

/** The three REAL worker texts (2026-12-03 — verbatim heads). */
const GOLDEN = [
  {
    scope: 'semantic',
    text: 'FINDING: backend/src/modules/pega/semantic/analyzer-declare.ts:62 — raw `Object.keys(json).filter(py|px)` conflates schema metadata (pyExpression, pyLabel, pyWhenCondition, pyClassName) with real properties declared in classDef.properties. Root cause: the key filter accepts every py*/px* key, so class metadata is treated as a property.',
  },
  {
    scope: 'interactions',
    text: 'CONCLUSIONS: FINDING: e2e/src/screenplay/interactions/WaitForText.ts:21 — the initial `await actor.answer(question)` (line 21) is never bounded by `deadline` (set at line 20); the only deadline guard sits inside the retry loop. Root cause: the first poll happens before any timeout check.',
  },
  {
    scope: 'expression',
    text: "FINDINGS: 1. backend/src/modules/pega/expression/ExprOperators.ts:71 — MODULO-by-zero throws PegExpressionError with code `'DIVISION_BY_ZERO'` while the message text says \"Modulo by zero\" (line 70-71)",
  },
];

/** The sample file of the negative cases (a REAL file in a temp workspace). */
const SAMPLE = [
  'export const alpha = 1;',
  'export const beta = 2;',
  'export const gamma = 3;',
  'export const delta = 4;',
  'export function omega(value) { return value.trim(); }',
];

/** The same file with a TYPED parameter (the literal quote does not exist). */
const SAMPLE_TYPED = [
  'export const alpha = 1;',
  'export const beta = 2;',
  'export const gamma = 3;',
  'export const delta = 4;',
  'export function omega(value: string) { return value.trim(); }',
];

/** A temp workspace that holds ONE real file (`subject.ts`). */
function workspaceWith(lines: string[]): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-golden-'));
  fs.writeFileSync(path.join(root, 'subject.ts'), lines.join('\n'));
  return root;
}

describe('SA4E-445 — the golden finding replay (the G3 benchmark)', () => {
  for (const g of GOLDEN) {
    it(`the golden ${g.scope} finding VERIFIES (the real defect survives)`, () => {
      const v = verifyFinding(g.text, REPO);
      expect(v.verified).toBe(true);
      expect(formatCheck(v)).toContain('VERIFIED');
    });
  }
});

describe('SA4E-445 P0-1 — the drift check keeps catching the bad citations', () => {
  it('a fabricated quote stays UNVERIFIED (the identifiers are not a subsequence)', () => {
    const root = workspaceWith(SAMPLE);
    try {
      const v = verifyFinding('FINDING: `subject.ts:1` — the call `omega(valve)` is wrong.', root);
      expect(v.verified).toBe(false);
      expect(formatCheck(v)).toContain('does not exist anywhere');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('a quote that lives at ANOTHER line stays a DRIFT', () => {
    const root = workspaceWith(SAMPLE);
    try {
      const v = verifyFinding('FINDING: `subject.ts:1` — the call `omega(value)` is wrong.', root);
      expect(v.verified).toBe(false);
      expect(formatCheck(v)).toContain('do not contain');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('a shorthand whose identifiers live at ANOTHER line is NOT rescued', () => {
    const root = workspaceWith(SAMPLE_TYPED);
    try {
      const v = verifyFinding('FINDING: `subject.ts:1` — the call `omega(value)` is wrong.', root);
      expect(v.verified).toBe(false);
      expect(formatCheck(v)).toContain('does not exist anywhere');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('SA4E-445 P0-2 — the language built-ins are never workspace symbols', () => {
  it('does NOT extract Object.keys / Number.MAX_SAFE_INTEGER / NaN / Infinity', () => {
    const { symbols } = extractCitations(
      'The code calls `Object.keys`, `Number.MAX_SAFE_INTEGER`, `NaN` and `Infinity` here.',
    );
    expect(symbols).not.toContain('Object.keys');
    expect(symbols).not.toContain('Number.MAX_SAFE_INTEGER');
    expect(symbols).not.toContain('NaN');
    expect(symbols).not.toContain('Infinity');
  });

  it('still extracts an INVENTED workspace symbol (the strict check stays)', () => {
    const { symbols } = extractCitations('The guard throws `FakeCustomError` here.');
    expect(symbols).toContain('FakeCustomError');
  });

  it('an invented symbol is still reported as "not found"', () => {
    const root = workspaceWith(SAMPLE);
    try {
      const v = verifyFinding('FINDING: `subject.ts:1` — the guard throws `FakeCustomError`.', root);
      expect(v.verified).toBe(false);
      expect(formatCheck(v)).toContain('not found: FakeCustomError');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('SA4E-445 P0-1 — the shorthand rule itself', () => {
  it('accepts the semantic shorthand of the cited line', () => {
    const cited = "const props: string[] = Object.keys(json).filter(k => k.startsWith('py') || k.startsWith('px'));";
    expect(matchesShorthand('Object.keys(json).filter(py|px)', cited)).toBe(true);
  });

  it('rejects a quote whose identifiers are not a subsequence', () => {
    expect(matchesShorthand('foo(bar)', 'foo(baz)')).toBe(false);
    expect(matchesShorthand('a.b.c.d', 'a.b')).toBe(false);
    expect(matchesShorthand('x = 1', 'y = 1')).toBe(false);
  });
});
