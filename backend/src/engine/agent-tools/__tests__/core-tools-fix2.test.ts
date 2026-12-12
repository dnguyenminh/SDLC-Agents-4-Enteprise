/**
 * SA4E-411 DEV-FIX-2 — SA4E-420 reproduction tests (TA-REVIEW-B §2):
 *  D420-1 skeleton must be snapshot-scoped, D420-2 IMPLEMENTATIONS must return
 *  the inheritors, SEC-05 skeleton honours the sanitized path, SEC-06 loader
 *  must not follow symlinks/junctions out of the workspace.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { SnapshotRetrievalService } from '../../retrieval/snapshot-retrieval.js';
import { CoreAgentTools } from '../core-tools.js';
import { createWorkspaceSourceLoader } from '../workspace-source-loader.js';
import { SandboxViolationError } from '../../security/sandbox.js';
import { makeRetrievalDb, P } from '../../retrieval/__tests__/retrieval-fixtures.js';

/** Windows sandboxes may forbid creating junctions (EPERM/EACCES); returns false only on permission denial. */
function tryCreateJunction(target: string, link: string): boolean {
  try {
    fs.symlinkSync(target, link, 'junction');
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EACCES') return false;
    throw err;
  }
}

const PIN = { repository_id: 'r1', commit_id: 'c1', index_snapshot_id: 'S1' };

describe('SA4E-420 fixes', () => {
  let db: SqliteAdapter;
  let tools: CoreAgentTools;
  beforeEach(async () => {
    db = await makeRetrievalDb();
    tools = new CoreAgentTools(db as any, new SnapshotRetrievalService(db as any), () => Buffer.alloc(16), async () => '');
  });
  afterEach(async () => {
    if (db.isConnected()) await db.disconnect();
  });

  it('D420-1: get_file_skeleton(S1) returns only S1 symbols although S2 shares commit+file', async () => {
    const r = await tools.getFileSkeleton(PIN, 'src/auth.ts');
    const names = r.data.map((e) => `${e.name}:${e.endLine}`).sort();
    // S1: AuthService(1-40), login(10-20); S2's AuthService(1-45) must NOT leak in
    expect(names).toEqual(['AuthService:40', 'login:20']);
    expect(r.evidenceIds).not.toContain('symAuth2');
  });

  it('SEC-05: get_file_skeleton queries with the sanitized (normalised) path', async () => {
    const r = await tools.getFileSkeleton(PIN, 'src\\auth.ts');
    expect(r.data.length).toBe(2);
  });

  it('D420-2: IMPLEMENTATIONS returns the inheriting classes, not the queried symbol', async () => {
    db.exec(`
      INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, name, kind, start_line, end_line) VALUES
        ('symChildA', '${P}', 'S1', 'f1', 'ChildA', 'class', 41, 50),
        ('symChildB', '${P}', 'S1', 'f1', 'ChildB', 'class', 51, 60);
      INSERT INTO symbol_relationship (id, project_id, snapshot_id, from_symbol_id, to_symbol_id, kind) VALUES
        ('inh1', '${P}', 'S1', 'symChildA', 'symAuth', 'INHERITS'),
        ('inh2', '${P}', 'S1', 'symChildB', 'symAuth', 'INHERITS');`);
    const r = await tools.queryCallGraph(PIN, 'symAuth', 'IMPLEMENTATIONS');
    expect(r.data.map((n) => n.id).sort()).toEqual(['symChildA', 'symChildB']);
    expect(r.data.map((n) => n.name).sort()).toEqual(['ChildA', 'ChildB']);
    expect(r.data.some((n) => n.id === 'symAuth')).toBe(false);
  });
});

describe('SEC-06 workspace source loader', () => {
  let ws: string;
  let outside: string;
  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fix2-loader-ws-'));
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'fix2-loader-out-'));
    fs.writeFileSync(path.join(outside, 'leak.txt'), 'TOP-SECRET', 'utf8');
    fs.mkdirSync(path.join(ws, 'src'));
    fs.writeFileSync(path.join(ws, 'src', 'ok.ts'), 'const ok = 1;', 'utf8');
  });

  it('reads a regular file inside the workspace', async () => {
    expect(await createWorkspaceSourceLoader(ws)('src/ok.ts')).toBe('const ok = 1;');
  });

  it('refuses a directory junction/symlink that points outside the workspace', async (ctx) => {
    if (!tryCreateJunction(outside, path.join(ws, 'linkdir'))) {
      ctx.skip(); // Restricted Windows sandbox blocks fs.symlinkSync(..., 'junction') with EPERM
    }
    await expect(createWorkspaceSourceLoader(ws)('linkdir/leak.txt')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
  });

  it('always translates SYMLINK_ESCAPE_FORBIDDEN from resolver to PATH_OUTSIDE_WORKSPACE (sandbox-safe SEC-06)', async () => {
    const rejectingResolver = (_root: string, rel: string): string => {
      throw new SandboxViolationError('SYMLINK_ESCAPE_FORBIDDEN', rel);
    };
    const load = createWorkspaceSourceLoader(ws, rejectingResolver);
    await expect(load('linkdir/leak.txt')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE.*SYMLINK_ESCAPE_FORBIDDEN/);
  });

  it('refuses traversal and absolute paths', async () => {
    const load = createWorkspaceSourceLoader(ws);
    await expect(load('../x')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
    await expect(load(path.join(outside, 'leak.txt'))).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
  });
});
