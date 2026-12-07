/**
 * SA4E-445 Z1..Z5 — the shared fixtures of the PHẦN-6 suites.
 *
 * The suites need REAL files on disk: the host verification reads the cited
 * source, the scope pre-fetch lists the directory, the scope split counts the
 * code files. Every suite therefore gets its own hermetic temp workspace
 * (removed when the suite finishes).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, vi } from 'vitest';

/** The temp roots created by this module (removed when the suite finishes). */
const roots: string[] = [];

/** Create a hermetic workspace root (removed after the suite). */
export function makeWorkspace(prefix = 'sa4e-445-z-'): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  roots.push(root);
  return root;
}

afterAll(() => {
  for (const root of roots) {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

/** Write a file under the workspace (the parent folders are created). */
export function writeWorkspaceFile(root: string, relPath: string, content: string): string {
  const abs = path.join(root, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  return abs;
}

/** Create `count` source files under `dir` (one folder per `perDir` files). */
export function makeSourceFiles(root: string, dir: string, count: number, perDir = 10): void {
  for (let i = 0; i < count; i++) {
    const sub = `mod-${Math.floor(i / perDir)}`;
    writeWorkspaceFile(root, `${dir}/${sub}/file-${i}.ts`, `export const v${i} = ${i};\n`);
  }
}

/** The e2e fixture whose lines 5-6 are COMMENTS (the Z3 rejection case). */
export const COMPATIBILITY_MATRIX = [
  "import { expect } from '@jest/globals';",
  '',
  "describe('compatibility matrix', () => {",
  "  it('lists the supported browsers', () => {",
  '    // the matrix is generated — do not edit by hand',
  '    // (the rows come from the browser catalogue)',
  "    expect(matrix).toHaveProperty('browsers');",
  '  });',
  '});',
  '',
].join('\n');

/** The e2e fixture with a REAL code line (the Z3 acceptance case). */
export const CONFIG_HYGIENE = [
  "import { readFileSync } from 'node:fs';",
  '',
  "describe('config hygiene', () => {",
  "  it('has no hard-coded token', () => {",
  "    const raw = readFileSync('config.json', 'utf8');",
  "    expect(raw).not.toContain('api_key');",
  '  });',
  '});',
  '',
].join('\n');

/** Create the e2e fixture tree of the blueprint (the exact file names matter). */
export function makeE2eFixture(root: string): void {
  writeWorkspaceFile(root, 'e2e/src/__tests__/config-hygiene.test.ts', CONFIG_HYGIENE);
  writeWorkspaceFile(root, 'e2e/src/__tests__/compatibility-matrix.test.ts', COMPATIBILITY_MATRIX);
  writeWorkspaceFile(root, 'e2e/src/helpers/wait.ts', 'export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));\n');
}

/** A fake KB port (the backend behaviour: ingest → id, get → text, delete). */
export interface FakeKb {
  callTool: ReturnType<typeof vi.fn>;
  entries: Map<number, string>;
  deleted: number[];
}

/** Build a fake KB port: `mem_ingest` returns a sequential id, `mem_get` the text. */
export function makeFakeKb(): FakeKb {
  const entries = new Map<number, string>();
  const deleted: number[] = [];
  let next = 900;
  const callTool = vi.fn(async (name: string, args: Record<string, unknown>): Promise<string> => {
    if (name === 'mem_ingest') {
      const id = ++next;
      entries.set(id, String(args.content ?? ''));
      return `Knowledge entry created: id=${id}`;
    }
    if (name === 'mem_get') {
      const id = Number(args.id);
      const text = entries.get(id);
      if (text === undefined) throw new Error(`no KB entry ${id}`);
      return JSON.stringify({ content: [{ type: 'text', text }] });
    }
    if (name === 'mem_delete') {
      deleted.push(Number(args.id));
      entries.delete(Number(args.id));
      return 'deleted';
    }
    return 'ok';
  });
  return { callTool, entries, deleted };
}

/** The ids of the `mem_delete` calls of a fake bridge. */
export function deletedIds(callTool: { mock: { calls: unknown[][] } }): number[] {
  return callTool.mock.calls
    .filter((c) => c[0] === 'mem_delete')
    .map((c) => Number((c[1] as { id: number }).id));
}
