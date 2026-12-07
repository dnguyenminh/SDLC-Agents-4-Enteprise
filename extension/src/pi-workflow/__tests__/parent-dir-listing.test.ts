/** A1: nearest-existing-directory listing for ENOENT feedback. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatListing, listNearestExistingDir } from '../parent-dir-listing.js';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdl-'));
  fs.mkdirSync(path.join(root, 'src', 'sub'), { recursive: true });
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'x');
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('listNearestExistingDir', () => {
  it('lists real entries, directories first with trailing slash', () => {
    const l = listNearestExistingDir(root, path.join(root, 'src', 'missing.ts'));
    expect(l.dir).toBe(path.join(root, 'src'));
    expect(l.entries).toEqual(['sub/', 'a.ts']);
  });
  it('falls back to the nearest existing ancestor for a deep missing path', () => {
    const l = listNearestExistingDir(root, path.join(root, 'src', 'x', 'y', 'z.ts'));
    expect(l.dir).toBe(path.join(root, 'src'));
  });
  it('hides node_modules and caps entries with a truncated count', () => {
    for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(root, `f${i}.txt`), '');
    const l = listNearestExistingDir(root, path.join(root, 'nope.ts'), 3);
    expect(l.entries).toHaveLength(3);
    expect(l.entries).not.toContain('node_modules/');
    expect(l.truncated).toBeGreaterThan(0);
    expect(formatListing(l)).toContain('more)');
  });
  it('reports an unreadable directory explicitly instead of staying silent', () => {
    const l = { dir: '/x', entries: [], truncated: 0, error: 'EACCES' };
    expect(formatListing(l)).toContain('could not list /x: EACCES');
  });
});
