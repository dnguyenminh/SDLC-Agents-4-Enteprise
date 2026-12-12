/**
 * SA4E — Unit tests (part 2) for the workspace file scanner: scanWorkspace
 * traversal/exclusion behaviour and loadFileMetadata sidecar handling.
 * Split from file-scanner.test.ts to keep each file under the CI line-count
 * gate (≤200 lines). No logic changed — tests only relocated.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  scanWorkspace,
  loadFileMetadata,
} from '../file-scanner.js';
import type { AppConfig } from '../../config.js';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-intel-scan-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(rel: string, content: string): string {
  const full = path.join(dir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf-8');
  return full;
}

function baseConfig(): AppConfig {
  return {
    port: 48721, host: '0.0.0.0', onnxModelPath: 'models/model.onnx', logLevel: 'info',
    viewerPort: 3202, watchEnabled: true, watchDebounceMs: 500, ollamaUrl: null,
    ollamaModel: 'nomic-embed-text', maxFileSize: 1_000_000, projectId: 'test-project',
    workspace: dir, indexTempDir: path.join(os.tmpdir(), 'CodeIntel'), dbPath: 'index.db',
    configPath: path.join(dir, '.code-intel', 'config.json'), dataDir: '.code-intel',
    sqliteDbPath: 'index.db', orchestrationConfigPath: 'orchestration.json',
    excludePatterns: ['node_modules', '.git'],
    includeExtensions: ['.ts', '.js', '.py', '.java', '.yml', '.gradle.kts'],
  };
}

function config(overrides: Partial<AppConfig> = {}): AppConfig {
  return { ...baseConfig(), ...overrides };
}

/**
 * SA4E-445: the indexer stores the FULL sha256 hex digest of the file content
 * (64 chars) — never a truncated 16-char prefix — because the Safe Write Path
 * compares that stored content_hash against a freshly computed sha256Hex(file).
 */
function fullSha256(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

describe('scanWorkspace', () => {
  it('returns scanned files with hashes and normalized relative paths', () => {
    const sources: Record<string, string> = {
      'a.ts': 'export const a = 1;',
      'lib/b.js': 'export default 1;',
      'lib/deep/c.py': 'x = 1',
    };
    for (const [rel, content] of Object.entries(sources)) write(rel, content);

    const results = scanWorkspace(config());
    expect(results).toHaveLength(3);
    const rels = results.map(r => r.relativePath).sort();
    expect(rels).toEqual(['a.ts', 'lib/b.js', 'lib/deep/c.py']);
    // SA4E-445: every stored hash is the FULL sha256 hex digest of that file.
    for (const r of results) {
      expect(r.contentHash).toBe(fullSha256(sources[r.relativePath]));
      expect(r.contentHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('respects .gitignore patterns', () => {
    write('.gitignore', '*.min.js\n');
    write('keep.js', 'const a = 1;');
    write('app.min.js', 'const b = 2;');

    const results = scanWorkspace(config());
    expect(results.map(r => r.relativePath)).toEqual(['keep.js']);
  });

  it('respects .codeintelignore overrides', () => {
    write('.codeintelignore', 'generated/\n');
    write('src/main.ts', 'export {};');
    write('generated/g.ts', 'export {};');

    const results = scanWorkspace(config());
    expect(results.map(r => r.relativePath)).toEqual(['src/main.ts']);
  });

  it('respects excludePatterns from config', () => {
    const cfg = config({ excludePatterns: ['vendor'] });
    write('vendor/v.ts', 'export {};');
    write('main.ts', 'export {};');

    const results = scanWorkspace(cfg);
    expect(results.map(r => r.relativePath)).toEqual(['main.ts']);
  });

  it('skips dotfiles and dot-directories', () => {
    write('.hidden.ts', 'export {};');
    write('.cache/x.ts', 'export {};');
    write('visible.ts', 'export {};');

    const results = scanWorkspace(config());
    expect(results.map(r => r.relativePath)).toEqual(['visible.ts']);
  });

  it('filters by includeExtensions', () => {
    const cfg = config({ includeExtensions: ['.py'] });
    write('a.ts', 'export {};');
    write('b.py', 'x = 1');

    const results = scanWorkspace(cfg);
    expect(results.map(r => r.relativePath)).toEqual(['b.py']);
  });

  it('skips files larger than maxFileSize', () => {
    const cfg = config({ maxFileSize: 5 });
    write('big.ts', 'x'.repeat(100));
    write('small.ts', 'x');

    const results = scanWorkspace(cfg);
    expect(results.map(r => r.relativePath)).toEqual(['small.ts']);
  });

  it('skips binary files with many null bytes', () => {
    write('bin.ts', `text${'\0'.repeat(10)}more`);
    write('ok.ts', 'export {};');

    const results = scanWorkspace(config());
    expect(results.map(r => r.relativePath)).toEqual(['ok.ts']);
  });

  // ---- SA4E-223: Gate 2 sync — new extensions pass when in includeExtensions (TC-04a) ----
  it('passes Gate 2 for new Salesforce extensions when configured', () => {
    const cfg = config({ includeExtensions: ['.page', '.apex', '.cmp', '.component', '.tokens', '.app', '.evt', '.intf', '.soql'] });
    write('ui/MyPage.page', '<apex:page controller="Foo"/>');
    write('code/MyClass.apex', 'public class MyClass {}');
    write('aura/MyCmp.cmp', '<aura:component/>');

    const results = scanWorkspace(cfg);
    const langs = results.map(r => `${r.relativePath}:${r.language}`).sort();
    expect(langs).toEqual([
      'aura/MyCmp.cmp:aura',
      'code/MyClass.apex:apex',
      'ui/MyPage.page:visualforce',
    ]);
  });

  it('skips new Salesforce extensions at Gate 2 when not in includeExtensions', () => {
    const results = scanWorkspace(config()); // baseConfig lacks .page/.apex/...
    expect(results.map(r => r.relativePath).filter(p => p.endsWith('.page') || p.endsWith('.apex'))).toEqual([]);
  });
});

describe('loadFileMetadata', () => {
  it('returns the parsed sidecar map when present', () => {
    write('.code-intel/file-meta.json', JSON.stringify({ 'src/a.ts': { fileAuthor: 'tester', fileVersion: '1.2.3' } }));
    const meta = loadFileMetadata(dir);
    expect(meta['src/a.ts']).toEqual({ fileAuthor: 'tester', fileVersion: '1.2.3' });
  });

  it('returns an empty object when missing or invalid', () => {
    expect(loadFileMetadata(dir)).toEqual({});
    write('.code-intel/file-meta.json', 'not-json');
    expect(loadFileMetadata(dir)).toEqual({});
  });
});
