/**
 * SA4E-475 F-1/F-2 — REGRESSION suite for the symlink/junction escape of the
 * KB file-access boundary (independent QA finding F-1 = Major, AC-5 FAIL).
 *
 * F-1 (root cause): the file-access boundary decided containment with LEXICAL
 * checks (`path.resolve` + prefix compare). A junction INSIDE the boundary that
 * points OUTSIDE was invisible: the read followed the link and the
 * out-of-boundary content was written into the knowledge base (QA row 658693).
 * Three call sites shared the lexical primitive: the legacy RELATIVE branch of
 * `legacy-path-gate.ts` (the leak), the resolver legacy branch (site #2) and
 * the READ path in `dispatchers/helpers.ts` (site #3).
 *
 * F-2 (test gap): the previous suite SKIPPED every symlink case on win32 and
 * had NO case for the leaking branch ⇒ CI on Windows stayed green while the
 * hole was open. EVERY case below RUNS on Windows (NTFS junction — no
 * elevated rights needed) and on POSIX (directory symlink).
 * SAFETY: the fixture — INCLUDING the junction — lives under
 * `%LOCALAPPDATA%\Temp\opencode\`, NEVER inside the repository tree.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import pino from 'pino';
import { MultiWorktreePathResolver } from '../multi-worktree-path-resolver.js';
import { WorkspaceAllowlist } from '../workspace-allowlist.js';
import { symlinkEscape } from '../real-path-containment.js';
import { makeTempDb, type TempDb } from '../../__tests__/sa4e-testkit.js';
import { handleIngestFile } from '../../modules/memory/dispatchers/crud-ingest-file.js';
import {
  OUTSIDE_MARKER, TEMP_BASE, createDirLink, createJunctionFixture, removeDirLink, writeFileAt,
  type JunctionFixture,
} from './sa4e-475-junction-fixture.js';

const logger = pino({ level: 'silent' });
const REL_DOC = path.join('documents', 'plan.md');

let fx: JunctionFixture;
let resolver: MultiWorktreePathResolver;

beforeAll(() => {
  fx = createJunctionFixture(REL_DOC);
  const allowlist = WorkspaceAllowlist.load(fx.repo, logger, {} as NodeJS.ProcessEnv, [fx.repo]);
  resolver = new MultiWorktreePathResolver(allowlist, fx.repo, logger);
});

afterAll(() => {
  // The link is removed FIRST so the recursive cleanup can never traverse it.
  fx.cleanup();
});

describe('SA4E-475 F-1/F-2 — mem_ingest_file containment (runs on Windows)', () => {
  let ctx: TempDb;
  beforeEach(async () => { ctx = await makeTempDb(); });
  afterEach(async () => { await ctx.close(); });

  async function ingest(args: Record<string, unknown>): Promise<string> {
    return handleIngestFile(ctx.engine, undefined, fx.repo, args, undefined, undefined, false, resolver);
  }
  async function rows(): Promise<Array<{ source: string; content: string }>> {
    return ctx.dbManager.getAdapter().allAsync('SELECT source, content FROM knowledge_entries', []);
  }
  async function rowCount(): Promise<number> { return (await rows()).length; }

  it('T1: junction escape on the LEGACY-RELATIVE branch is rejected, zero rows', async () => {
    const out = await ingest({ file_path: path.join('link-out', 'secret.txt') });
    expect(out).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(out).toContain('is outside workspace root');
    expect(out).toContain(path.join(fx.outside, 'secret.txt'));
    expect(await rowCount()).toBe(0);
  });

  it('T2: junction escape on the LEGACY-ABSOLUTE branch is rejected, zero rows', async () => {
    const out = await ingest({ file_path: path.join(fx.repo, 'link-out', 'secret.txt') });
    expect(out).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(out).toContain(path.join(fx.outside, 'secret.txt'));
    expect(await rowCount()).toBe(0);
  });

  it('T3: junction escape on the base_dir branch is rejected, zero rows', async () => {
    const out = await ingest({ file_path: path.join('link-out', 'secret.txt'), base_dir: fx.repo });
    expect(out).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(out).toContain(path.join(fx.outside, 'secret.txt'));
    expect(await rowCount()).toBe(0);
  });

  it('T4: junction escape via the RESOLVER without base_dir is rejected (site #2)', () => {
    const r = resolver.resolve({ filePath: path.join('link-out', 'secret.txt') });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('PATH_REJECTED_OUTSIDE_WORKSPACE');
  });

  it('T5: ../ traversal is rejected on every branch, zero rows', async () => {
    expect(await ingest({ file_path: '../outside/secret.txt' })).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await ingest({ file_path: '../outside/secret.txt', base_dir: fx.repo }))
      .toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await rowCount()).toBe(0);
  });

  it('T6: a sibling-prefix directory (<repo>-evil) is rejected on every branch', async () => {
    expect(await ingest({ file_path: path.join(fx.sibling, 'secret.txt') }))
      .toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await ingest({ file_path: '../repo-evil/secret.txt' }))
      .toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await ingest({ file_path: path.join(fx.sibling, 'secret.txt'), base_dir: fx.repo }))
      .toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await rowCount()).toBe(0);
  });

  it('T8: a NUL byte is rejected on every branch, zero rows', async () => {
    expect(await ingest({ file_path: 'link-out/secret\0.txt' }))
      .toContain('file_path contains invalid characters (NUL byte)');
    expect(await ingest({ file_path: 'link-out/secret\0.txt', base_dir: fx.repo }))
      .toContain('file_path contains invalid characters (NUL byte)');
    expect(await rowCount()).toBe(0);
  });

  it('a drive-relative path (C:foo) is rejected, zero rows', async () => {
    expect(await ingest({ file_path: 'C:secret.txt' })).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await ingest({ file_path: 'C:secret.txt', base_dir: fx.repo }))
      .toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await rowCount()).toBe(0);
  });

  it.skipIf(process.platform !== 'win32')('T7: a CASE-VARIANT in-boundary path is accepted (no false positive)', async () => {
    const out = await ingest({ file_path: path.join('DOCUMENTS', 'plan.md') });
    expect(JSON.parse(out)).toMatchObject({ status: 'ingested', entries: 1 });
    expect(await rowCount()).toBe(1);
  });

  it('a MISSING file inside the boundary is a not-found error, not a containment rejection', async () => {
    const out = await ingest({ file_path: path.join('documents', 'does-not-exist.md') });
    expect(out).not.toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(out).toContain('file not found');
    expect(await rowCount()).toBe(0);
  });

  it('a MISSING file behind the junction is still an escape (rejected), zero rows', async () => {
    const out = await ingest({ file_path: path.join('link-out', 'does-not-exist.md') });
    expect(out).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await rowCount()).toBe(0);
  });

  it('T10: no ingested row ever contains the out-of-boundary marker', async () => {
    await ingest({ file_path: path.join('link-out', 'secret.txt') });
    await ingest({ file_path: path.join(fx.sibling, 'secret.txt') });
    await ingest({ file_path: REL_DOC });
    const stored = await rows();
    expect(stored.filter((r) => r.content.includes(OUTSIDE_MARKER))).toHaveLength(0);
    expect(stored).toHaveLength(1);
  });

  it('the in-boundary behaviours still work: absolute, relative and base_dir', async () => {
    const cases = [
      { file_path: path.join(fx.repo, REL_DOC) },
      { file_path: REL_DOC },
      { file_path: REL_DOC, base_dir: fx.repo },
    ];
    for (let i = 0; i < cases.length; i++) {
      const parsed = JSON.parse(await ingest(cases[i]));
      if (i === 0) {
        expect(parsed).toMatchObject({ status: 'ingested', entries: 1 });
      } else {
        expect(['ingested', 'skipped']).toContain(parsed.status);
      }
    }
  });

  it('removing the junction does NOT delete its target (data-loss guard)', () => {
    const probe = path.join(fx.repo, 'probe-link');
    createDirLink(fx.outside, probe);
    removeDirLink(probe);
    expect(fs.existsSync(path.join(fx.outside, 'secret.txt'))).toBe(true);
    expect(fs.existsSync(probe)).toBe(false);
  });
});

describe('SA4E-475 F-1 — the ROOT itself behind a junction (no false positive)', () => {
  it('T9: a legit file reached through a junctioned root is accepted', () => {
    const root = fs.mkdtempSync(path.join(TEMP_BASE, 'sa4e475-rootjunction-'));
    const real = path.join(root, 'real-repo');
    const junction = path.join(root, 'repo-junction');
    fs.mkdirSync(real, { recursive: true });
    writeFileAt(real, REL_DOC, '# PLAN\n');
    createDirLink(real, junction);
    try {
      // The primitive: realpath(root) vs realpath(candidate) ⇒ no false positive.
      expect(symlinkEscape(junction, path.join(junction, REL_DOC))).toBeNull();
      // The pipeline: the junctioned root is an ALLOWLISTED root.
      const allowlist = WorkspaceAllowlist.load(junction, logger, {} as NodeJS.ProcessEnv, [junction]);
      const junctionResolver = new MultiWorktreePathResolver(allowlist, junction, logger);
      expect(junctionResolver.resolve({ filePath: REL_DOC, baseDir: junction }).ok).toBe(true);
    } finally {
      removeDirLink(junction);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
