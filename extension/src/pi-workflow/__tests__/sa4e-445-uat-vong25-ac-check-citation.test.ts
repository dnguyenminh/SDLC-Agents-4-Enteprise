/**
 * SA4E-445 Vòng 2.5 — the RUNTIME half of the SM AC-check (the citations).
 *
 * THE MEASURED DEFECT (UAT r2): the entry `#653347` really holds
 * `ExprNodeEvaluator.ts:41-43/51-52/104` but the coordinator block showed
 * `ExprNodeValidator.ts:56-57` — the FIRST citation of the body was a
 * SECONDARY mention, so the coordinator cited the WRONG file.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildVerifiedFindingsBlock } from '../peer/verified-findings-block.js';

describe('SA4E-445 Vòng 2.5 — firstCitation cites the CLAIM, not a secondary mention', () => {
  let dir = '';
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-cite-'));
  });
  afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  const write = (name: string, body: string): string => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, body, 'utf8');
    return file;
  };

  const entry = (localPath: string) => ({
    kbId: 653347, role: 'qa-agent', scope: 'semantic', round: 1, verifier: false,
    chars: bodyLength(localPath), createdAt: new Date().toISOString(), declaredCount: 1, verified: true, localPath,
  });

  it('M4-R8 the CLAIM line wins over an earlier secondary mention', () => {
    const file = write('claim.md', [
      'Checked: backend/src/modules/pega/semantic/analyzer-flow.ts:89 — via the earlier helper',
      'FINDING: backend/src/modules/pega/semantic/analyzer-declare.ts:62 — the declaration is never validated',
    ].join('\n'));
    const block = buildVerifiedFindingsBlock([entry(file)])!;
    expect(block).toContain('backend/src/modules/pega/semantic/analyzer-declare.ts:62');
    expect(block).not.toContain('analyzer-flow.ts:89');
  });

  it('M4-R9 a host-annotated line is NEVER cited', () => {
    const file = write('annotated.md', [
      '> [SYSTEM-CHECK UNVERIFIED] backend/src/modules/pega/semantic/analyzer-declare.ts:24 — the file was not read',
      'FINDING: backend/src/modules/pega/expression/ExprOperators.ts:71 — the modulo throws',
    ].join('\n'));
    const block = buildVerifiedFindingsBlock([entry(file)])!;
    expect(block).toContain('backend/src/modules/pega/expression/ExprOperators.ts:71');
    expect(block).not.toContain('analyzer-declare.ts:24');
  });
});

/** The length of the local body of an entry (0 when it cannot be read). */
function bodyLength(localPath: string): number {
  try { return fs.readFileSync(localPath, 'utf8').length; } catch { return 0; }
}
