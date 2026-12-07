import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
vi.mock('vscode', () => ({
  workspace: {
    workspaceFolders: [{ uri: { fsPath: process.cwd() } }]
  }
}));
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { TMP_DIR, ensureTmpDir, cleanTmpDir } from './backend-local-tools.fixtures';

/**
 * Per-ref containment of `embed_image` (STC UT-13, SEC-03).
 *
 * SA4E-445 vá 4 (P2 #3 — follow-up): extracted from
 * `backend-local-tools.envelopes.test.ts` so every function stays ≤20 lines
 * (BR-18 size gate). The ASSERTIONS are unchanged — only their location.
 */

/** The fixture: an in-root image + 2 REAL outside refs (abs + relative escape). */
interface Sec01Case {
  caseDir: string;
  outsideAbs: string;
  escapeName: string;
  escapeAbs: string;
}

/** Create the fixture: an in-root image + an absolute + a relative-escape ref. */
function makeSec01Case(): Sec01Case {
  const caseDir = path.join(TMP_DIR, 'sec01');
  const imgDir = path.join(caseDir, 'img');
  fs.mkdirSync(imgDir, { recursive: true });
  fs.writeFileSync(path.join(imgDir, 'a.png'), Buffer.from('inner'));
  const outsideAbs = path.join(os.tmpdir(), 'sa4e-356-sec01-outside.png');
  fs.writeFileSync(outsideAbs, Buffer.from('outside'));
  const escapeName = 'sa4e-356-sec01-escape.png';
  const escapeAbs = path.join(path.dirname(TMP_DIR), escapeName);
  fs.writeFileSync(escapeAbs, Buffer.from('escape'));
  return { caseDir, outsideAbs, escapeName, escapeAbs };
}

/** The markdown with 4 refs: 1 in-root, 2 outside, 1 missing. */
function sec01Markdown(c: Sec01Case): string {
  return [
    '![ok](./img/a.png)',
    `![abs](${c.outsideAbs})`,
    `![esc](../../${c.escapeName})`,
    '![missing](./img/not-here.png)',
  ].join('\n');
}

/** Assert the containment: 1 embedded, 3 skipped, the outside refs verbatim. */
async function expectSec01Containment(c: Sec01Case): Promise<void> {
  const { embedMarkdownImages } = await import('../backend-local-tools');
  const { output, embedded, skipped } = embedMarkdownImages(sec01Markdown(c), c.caseDir, TMP_DIR);
  expect(embedded).toBe(1);
  expect(skipped).toBe(3);
  expect(output).toContain(`![abs](${c.outsideAbs})`);
  expect(output).toContain(`![esc](../../${c.escapeName})`);
  expect(output).toContain('data:image/png;base64,');
}

/** Remove the 2 REAL outside files (always called). */
function removeSec01Outside(c: Sec01Case): void {
  if (fs.existsSync(c.outsideAbs)) fs.unlinkSync(c.outsideAbs);
  if (fs.existsSync(c.escapeAbs)) fs.unlinkSync(c.escapeAbs);
}

describe('embed_image containment (STC UT-13, SEC-03)', () => {
  beforeAll(() => {
    ensureTmpDir();
  });

  afterAll(() => {
    cleanTmpDir();
  });

  // STC: UT-13 — per-ref containment at unit level (fail-closed skip).
  // PROOF shape: the outside refs point at REAL files outside the root — a
  // skip then proves containment (not a missing-file skip).
  it('T-SEC01: outside refs are skipped verbatim, in-root refs embedded', async () => {
    const c = makeSec01Case();
    try {
      await expectSec01Containment(c);
    } finally {
      removeSec01Outside(c);
    }
  });
});
