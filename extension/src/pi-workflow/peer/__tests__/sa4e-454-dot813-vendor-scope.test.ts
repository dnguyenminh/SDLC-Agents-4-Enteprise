/**
 * SA4E-454 dot 8.7.13 — vendored/minified bundles NEVER appear in a scope
 * listing. Live evidence (session `30227548`): the UI worker whose scope
 * resolved to `extension/webview-assets` drew `3d-force-graph.min.js` (one
 * logical line, 1.3 MB), compacted once and filed INCOMPLETE SYNTHESIS.
 */
import { describe, it, expect, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { listScopeFiles, VENDOR_FILE_RE } from '../worker-scope-prefetch-list.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-vendor-scope-'));
afterAll(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* temp */ } });

function write(rel: string): void {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), 'x');
}

describe('dot 8.7.13 — vendor/minified files are excluded from scope listings', () => {
  it('VENDOR_FILE_RE matches min/bundle builds only', () => {
    expect(VENDOR_FILE_RE.test('3d-force-graph.min.js')).toBe(true);
    expect(VENDOR_FILE_RE.test('app.bundle.css')).toBe(true);
    expect(VENDOR_FILE_RE.test('chunk.min.mjs')).toBe(true);
    expect(VENDOR_FILE_RE.test('chat-subagent-rail.js')).toBe(false);
    expect(VENDOR_FILE_RE.test('panel.js')).toBe(false);
  });

  it('a DIRECTORY scope lists real sources, never *.min.js', () => {
    write('extension/webview-assets/chat/panel.js');
    write('extension/webview-assets/3d-force-graph.min.js');
    write('extension/webview-assets/vendor.bundle.css');
    const res = listScopeFiles(root, 'extension/webview-assets', { excludeTests: true });
    const names = res.files.map((f) => path.basename(f));
    expect(names).toContain('panel.js');
    expect(names).not.toContain('3d-force-graph.min.js');
    expect(names).not.toContain('vendor.bundle.css');
  });

  it('a BATCH scope (#files=) also drops the vendor files', () => {
    write('lib/keep.ts');
    write('lib/lib.min.js');
    const res = listScopeFiles(root, 'lib#files=lib/keep.ts,lib/lib.min.js', { excludeTests: true });
    const files = Array.isArray(res) ? res : res.files;
    expect(files.some((f) => f.endsWith('lib.min.js'))).toBe(false);
    expect(files.some((f) => f.endsWith('keep.ts'))).toBe(true);
  });
});