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

/** The fixture of the symlink case (the inside dir + the outside dir + links). */
interface SymlinkCase {
  caseDir: string;
  outsideDir: string;
  linkOut: string;
  linkIn: string;
}

/** Create the 2 links (the dir link to the outside + the file link inside). */
function makeLinks(caseDir: string, outsideDir: string): SymlinkCase {
  const type = process.platform === 'win32' ? 'junction' : undefined;
  const linkOut = path.join(caseDir, 'link-out');
  const linkIn = path.join(caseDir, 'link-in.md');
  try {
    (fs as any).symlinkSync(outsideDir, linkOut, type as any);
  } catch {
    // Junction fallback for the dir link on Windows without privilege.
    (fs as any).symlinkSync(outsideDir, linkOut, 'junction');
  }
  fs.symlinkSync(path.join(caseDir, 'inner.md'), linkIn);
  return { caseDir, outsideDir, linkOut, linkIn };
}

/**
 * Create the fixture: an inside file, an outside secret and the 2 links.
 *
 * SA4E-445 vá 4 (P2 #3 — follow-up): the OUTSIDE dir lives in the OS temp
 * dir — it used to live NEXT TO the temp root, i.e. INSIDE the repo, and the
 * early-return path (symlink creation unavailable) skipped the cleanup ⇒ the
 * `sa4e-356-sq1-outside/secret.md` rác file came back on every test run.
 *
 * On a partial failure (the OS forbids the links) the fixture is REMOVED
 * before rethrowing ⇒ the graceful-skip path leaves nothing behind.
 */
function makeSymlinkCase(): SymlinkCase {
  const caseDir = path.join(TMP_DIR, 'sq1-links');
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-356-sq1-outside-'));
  try {
    fs.mkdirSync(caseDir, { recursive: true });
    fs.writeFileSync(path.join(outsideDir, 'secret.md'), 'secret');
    fs.writeFileSync(path.join(caseDir, 'inner.md'), 'inner');
    return makeLinks(caseDir, outsideDir);
  } catch (err) {
    removeSymlinkCase({ caseDir, outsideDir, linkOut: '', linkIn: '' });
    throw err;
  }
}

/** The guard under test (its resolution payload + the raw display path). */
type SymlinkGuard = (
  resolution: { ok: boolean; resolvedPath: string; rootSource: string; rootPath: string },
  rawDisplay: string,
) => string | null;

/** Assert the 2 behaviours: the outward link is blocked, the inner link passes. */
function expectSymlinkBehaviour(guard: SymlinkGuard, fixture: SymlinkCase): void {
  const viaOut = path.join(fixture.linkOut, 'secret.md');
  expect(
    guard({ ok: true, resolvedPath: viaOut, rootSource: 'workspace', rootPath: TMP_DIR }, viaOut),
  ).toContain('PATH_REJECTED_OUTSIDE_WORKSPACE:');
  const inner = fs.realpathSync(fixture.linkIn);
  expect(
    guard({ ok: true, resolvedPath: fixture.linkIn, rootSource: 'workspace', rootPath: TMP_DIR }, fixture.linkIn),
  ).toBeNull();
  expect(inner.startsWith(TMP_DIR)).toBe(true);
}

/** Remove the fixture (the inside dir + the outside dir) — always called. */
function removeSymlinkCase(fixture: SymlinkCase): void {
  if (fixture.caseDir && fs.existsSync(fixture.caseDir)) {
    fs.rmSync(fixture.caseDir, { recursive: true, force: true });
  }
  if (fixture.outsideDir && fs.existsSync(fixture.outsideDir)) {
    fs.rmSync(fixture.outsideDir, { recursive: true, force: true });
  }
}

describe('checkSymlinkGuard (STC IT-10 SQ-1 guard unit, SEC-03)', () => {
  beforeAll(() => {
    ensureTmpDir();
  });

  afterAll(() => {
    cleanTmpDir();
  });

  it('passes normal in-root paths', async () => {
    const { checkSymlinkGuard } = await import('../backend-local-tools');
    const target = path.join(TMP_DIR, 'sq1-normal.md');
    fs.writeFileSync(target, 'x');
    expect(
      checkSymlinkGuard({ ok: true, resolvedPath: target, rootSource: 'workspace', rootPath: TMP_DIR }, target),
    ).toBeNull();
  });

  it('skips the guard on cwd_fallback (no boundary there)', async () => {
    const { checkSymlinkGuard } = await import('../backend-local-tools');
    expect(
      checkSymlinkGuard(
        { ok: true, resolvedPath: '/elsewhere/x.md', rootSource: 'cwd_fallback', rootPath: process.cwd() },
        '/elsewhere/x.md',
      ),
    ).toBeNull();
  });

  it('reports FS_ERROR when the parent is missing', async () => {
    const { checkSymlinkGuard } = await import('../backend-local-tools');
    const target = path.join(TMP_DIR, 'sq1-no-such-dir', 'x.md');
    const err = checkSymlinkGuard(
      { ok: true, resolvedPath: target, rootSource: 'workspace', rootPath: TMP_DIR },
      target,
    );
    expect(err).toContain('FS_ERROR: Failed to resolve parent dir');
  });

  // STC: IT-10 — symlink escape blocked, internal link passes. Graceful skip
  // when the OS/user forbids symlink creation (N-QA3).
  it('blocks symlink escapes but passes internal links (or skips gracefully)', async () => {
    const { checkSymlinkGuard } = await import('../backend-local-tools');
    let fixture: SymlinkCase;
    try {
      fixture = makeSymlinkCase();
    } catch (err: any) {
      console.warn(`SQ-1 SKIPPED: fixture setup unavailable (${err?.message ?? err})`);
      return;
    }
    try {
      // (a) read via outward link → blocked by the parent-realpath re-check.
      // (b) internal link → passes (node_modules/.bin-style use intact).
      expectSymlinkBehaviour(checkSymlinkGuard, fixture);
    } finally {
      removeSymlinkCase(fixture);
    }
  });
});
