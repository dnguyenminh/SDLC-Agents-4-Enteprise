/**
 * SA4E-445 vá 4 (P0, mục 1) — the CITATION replay of the live session
 * `979fa5f4` (the three host-side false negatives).
 *
 *   1a. a Pega PROPERTY (`shape.pyFlowActionName`) was cut into the file
 *       `shape.py` ⇒ the host reported `not found: shape.py`;
 *   1b. a QUALIFIED symbol (`PegaBuiltinFunctions.call`) never appears
 *       literally in the source (the class + the static method do) ⇒ the host
 *       reported `not found: PegaBuiltinFunctions.call`;
 *   1c. a BARE file name (`types.ts`) exists in MANY folders ⇒ the resolver
 *       stays ambiguous ⇒ the host reported `not found: types.ts`.
 *
 * The fixtures are the REAL files of this repository.
 */
import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { extractCitations, verifyFinding } from '../peer/finding-verify.js';
import { symbolInCitedFiles } from '../peer/finding-verify-scan.js';

/** The repo root — the fixtures are the REAL files. */
const REPO = path.resolve(__dirname, '../../../../');

const AST = 'backend/src/modules/pega/expression/PegaExpressionAst.ts';
const MCP = 'backend/src/modules/orchestration/McpConfigService.ts';

describe('bug 1a — a Pega PROPERTY is not a file', () => {
  it('cuts shape.pyFlowActionName / row.pyCondition into NO file', () => {
    const c = extractCitations('shape.pyFlowActionName and row.pyCondition in analyzer-flow.ts:15');
    expect(c.files).toEqual(['analyzer-flow.ts']);
  });
});

describe('bug 1b — a qualified symbol `Owner.member`', () => {
  it('accepts PegaBuiltinFunctions.call when the file declares both parts', () => {
    expect(symbolInCitedFiles(REPO, 'PegaBuiltinFunctions.call', [AST])).toBe(true);
  });

  it('still rejects an invented member of a real class', () => {
    expect(symbolInCitedFiles(REPO, 'PegaBuiltinFunctions.nonExistentMethod', [AST])).toBe(false);
  });

  it('still rejects an invented plain symbol', () => {
    expect(symbolInCitedFiles(REPO, 'getJwtSecret', [MCP])).toBe(false);
  });
});

describe('bug 1c — a bare file name resolves in the folder that resolved', () => {
  const report = [
    'FINDING: backend/src/modules/pega/semantic/analyzer-flow.ts:98 — the analyzer skips the empty case.',
    'FINDING: types.ts:21-25 — the result type does not model the empty case.',
  ].join('\n');

  it('resolves types.ts to the sibling of analyzer-flow.ts (no "not found")', () => {
    const v = verifyFinding(report, REPO);
    expect(v.checks.find((c) => c.kind === 'file' && c.ref === 'types.ts')?.found).toBe(true);
    expect(v.verified).toBe(true);
  });

  it('never reports the bare name as missing', () => {
    const v = verifyFinding(report, REPO);
    const missing = v.checks.filter((c) => !c.found).map((c) => c.ref);
    expect(missing).not.toContain('types.ts');
  });
});
