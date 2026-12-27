import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import {
  classifyRelPath,
  detectBulkImportPrefixes,
  emptyBoundaryRules,
  isTestFile,
  parseGitattributesVendored,
} from '../repo-boundary-detector.js';
import {
  clearRepoBoundaryCache,
  formatBoundaryForKb,
  parseBoundaryFromKbText,
} from '../repo-boundary-kb.js';
import { runAuditLocWithBoundary } from '../audit-loc-tool.js';

let tmpDir: string;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-boundary-'));
  clearRepoBoundaryCache();
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  clearRepoBoundaryCache();
});

function writeLines(rel: string, count: number): void {
  const full = path.join(tmpDir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, Array.from({ length: count }, (_, i) => `const v${i} = ${i};`).join('\n') + '\n');
}

function makeFakeBridge(kbEntries: string[]): { tools: AgentTool[]; ingested: string[] } {
  const ingested: string[] = [];
  const searchTool = {
    name: 'mem_search',
    execute: vi.fn(async () => ({
      content: [{ type: 'text', text: kbEntries.join('\n\n') }],
      details: {},
    })),
  } as unknown as AgentTool;
  const ingestTool = {
    name: 'mem_ingest',
    execute: vi.fn(async (_id: string, args: { content?: string }) => {
      if (args.content) ingested.push(args.content);
      return { content: [{ type: 'text', text: 'ok' }], details: {} };
    }),
  } as unknown as AgentTool;
  return { tools: [searchTool, ingestTool], ingested };
}

describe('repo-boundary-detector', () => {
  it('detects universal test file conventions across languages', () => {
    expect(isTestFile('src/__tests__/foo.ts')).toBe(true);
    expect(isTestFile('backend/tests/test_utils.py')).toBe(true);
    expect(isTestFile('pkg/service_test.go')).toBe(true);
    expect(isTestFile('src/app/widget.spec.tsx')).toBe(true);
    expect(isTestFile('src/main/FooTest.java')).toBe(true);
    expect(isTestFile('src/services/OrderService.ts')).toBe(false);
  });

  it('parses linguist-vendored and linguist-generated from .gitattributes', () => {
    fs.writeFileSync(
      path.join(tmpDir, '.gitattributes'),
      [
        '# comment',
        'packages/extern/** linguist-vendored',
        'gen/api/* linguist-generated=true',
        'src/app/** linguist-vendored=false',
      ].join('\n'),
    );
    expect(parseGitattributesVendored(tmpDir)).toEqual(['packages/extern', 'gen/api']);
  });

  it('applies precedence: confirmedActive > confirmedVendored > test > gitattributes > autoVendored', () => {
    const rules = {
      ...emptyBoundaryRules('kb-confirmed'),
      confirmedActive: ['extern/our-fork'],
      confirmedVendored: ['extern'],
      gitattributesVendored: ['gen'],
      autoVendored: ['imported/ui'],
    };
    expect(classifyRelPath('extern/our-fork/index.ts', rules)).toBe('active');
    expect(classifyRelPath('extern/lib/big.ts', rules)).toBe('vendored');
    expect(classifyRelPath('src/__tests__/big.test.ts', rules)).toBe('test');
    expect(classifyRelPath('gen/client.ts', rules)).toBe('vendored');
    expect(classifyRelPath('imported/ui/panel.tsx', rules)).toBe('vendored');
    expect(classifyRelPath('src/core/service.ts', rules)).toBe('active');
  });
});

describe('repo-boundary-kb & audit_loc integration', () => {
  it('round-trips auto-detected and confirmed KB entries', () => {
    const text = formatBoundaryForKb(
      { ...emptyBoundaryRules('kb-confirmed'), confirmedVendored: ['bundle/app'], autoVendored: ['legacy/lib'] },
      'confirmed',
    );
    const parsed = parseBoundaryFromKbText(text);
    expect(parsed.found).toBe(true);
    expect(parsed.rules.source).toBe('kb-confirmed');
    expect(parsed.rules.confirmedVendored).toEqual(['bundle/app']);
    expect(parsed.rules.autoVendored).toEqual(['legacy/lib']);
  });

  it('auto-persists gitattributes boundary to KB on first run and classifies roles', async () => {
    fs.writeFileSync(path.join(tmpDir, '.gitattributes'), 'libs/ext/** linguist-vendored\n');
    writeLines('src/service.ts', 240);
    writeLines('libs/ext/widget.ts', 300);
    writeLines('src/__tests__/service.test.ts', 220);

    const bridge = makeFakeBridge([]);
    const res = await runAuditLocWithBoundary(tmpDir, { max_lines: 200 }, bridge.tools);
    await new Promise((r) => setTimeout(r, 15));

    expect(res.roleCounts).toEqual({ active: 1, vendored: 1, test: 1 });
    expect(res.violations.map((v) => `${v.role}:${v.rel}`)).toEqual([
      'vendored:libs/ext/widget.ts',
      'active:src/service.ts',
      'test:src/__tests__/service.test.ts',
    ]);
    expect(bridge.ingested.length).toBe(1);
    expect(bridge.ingested[0]).toContain('libs/ext');
  });

  it('respects confirmed KB entry without overwriting it and supports exclude_tests', async () => {
    writeLines('src/core.ts', 250);
    writeLines('subapp/big.ts', 400);
    writeLines('src/__tests__/core.test.ts', 260);
    const confirmedEntry = formatBoundaryForKb(
      { ...emptyBoundaryRules('kb-confirmed'), confirmedVendored: ['subapp'] },
      'confirmed',
    );
    const bridge = makeFakeBridge([confirmedEntry]);
    const res = await runAuditLocWithBoundary(tmpDir, { max_lines: 200, exclude_tests: true }, bridge.tools);
    await new Promise((r) => setTimeout(r, 15));

    expect(res.boundarySource).toBe('kb-confirmed');
    expect(res.violations.map((v) => `${v.role}:${v.rel}`)).toEqual([
      'vendored:subapp/big.ts',
      'active:src/core.ts',
    ]);
    expect(bridge.ingested.length).toBe(0);
  });

  it('detects bulk-imported subtrees via relative git churn even with >1 commit', () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: tmpDir, stdio: 'ignore' });
    git('init');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');

    for (let i = 0; i < 12; i++) writeLines(`bundle/app/f${i}.ts`, 10);
    for (let i = 0; i < 10; i++) writeLines(`core/src/a${i}.ts`, 10);
    git('add', '.');
    git('commit', '-m', 'initial');

    // One tiny maintenance touch to the vendored subtree (2 commits total)
    writeLines('bundle/app/f0.ts', 12);
    git('add', 'bundle/app/f0.ts');
    git('commit', '-m', 'tweak bundle');

    // Active subtree accumulates many more commits
    for (let c = 0; c < 10; c++) {
      writeLines(`core/src/a0.ts`, 11 + c);
      git('add', 'core/src/a0.ts');
      git('commit', '-m', `active ${c}`);
    }

    const counts = new Map([['bundle/app', 12], ['core/src', 10]]);
    const detected = detectBulkImportPrefixes(tmpDir, counts, { maxRelativeChurn: 0.25, minFilesPerCommit: 6 });
    expect(detected).toEqual(['bundle/app']);
  });
});
