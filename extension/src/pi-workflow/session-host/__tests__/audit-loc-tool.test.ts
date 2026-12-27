import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runAuditLoc, AUDIT_LOC_TOOL_NAME } from '../audit-loc-tool.js';
import { isReadOnlyTool } from '../tool-capability-registry.js';

let tmpDir: string;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-loc-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

function writeLines(rel: string, count: number): void {
  const full = path.join(tmpDir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, Array.from({ length: count }, (_, i) => `const x${i} = ${i};`).join('\n') + '\n');
}

describe('audit_loc tool', () => {
  it('is declared read-only in TOOL_ACCESS_REGISTRY', () => {
    expect(isReadOnlyTool(AUDIT_LOC_TOOL_NAME)).toBe(true);
  });

  it('counts exact lines, sorts descending, and excludes vendor/generated/third_party/d.ts', () => {
    writeLines('src/big.ts', 250);
    writeLines('src/med.java', 205);
    writeLines('src/ok.ts', 200);
    writeLines('src/types.d.ts', 400);
    writeLines('src/third_party/bundle.js', 900);
    writeLines('src/app.min.js', 500);
    writeLines('node_modules/pkg/index.js', 800);

    const res = runAuditLoc(tmpDir, { max_lines: 200 });
    expect(res.scanned).toBe(3);
    expect(res.violations).toEqual([
      { rel: 'src/big.ts', lines: 250, over: 50 },
      { rel: 'src/med.java', lines: 205, over: 5 },
    ]);
  });

  it('filters by path and extensions', () => {
    writeLines('backend/a.ts', 210);
    writeLines('frontend/b.ts', 220);
    writeLines('backend/c.py', 230);

    const res = runAuditLoc(tmpDir, { path: 'backend', extensions: ['ts'] });
    expect(res.scanned).toBe(1);
    expect(res.violations).toEqual([{ rel: 'backend/a.ts', lines: 210, over: 10 }]);
  });

  it('rejects directory traversal outside workspace root', () => {
    expect(() => runAuditLoc(tmpDir, { path: '..' })).toThrow();
  });
});
