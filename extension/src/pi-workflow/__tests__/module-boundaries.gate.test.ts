/**
 * SA4E-445 — Module-boundary gate (the fast static import scanner).
 *
 * Enforces the internal layering of `extension/src/` (Omega-style core/memory/
 * sdk separation): every layer rule below is checked against the LIVE tree on
 * every run. Measured CLEAN on 2026-12-26 (1682 files, 0 violations) — the
 * baseline is therefore EMPTY and every new leak fails the gate immediately.
 *
 * The scanner is deterministic: comments are stripped, `__tests__/` and
 * `*.test.ts` are ignored, only relative specifiers + the `vscode` builtin are
 * resolved (node:/package specifiers are not internal layers). A built-in
 * POSITIVE CONTROL proves the scanner cannot silently pass on a broken parse.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** One layering rule: files under `layer/` may not import any `forbidden` target. */
interface LayerRule {
  /** Layer directory, posix-style relative to `extension/src`. */
  layer: string;
  /** Forbidden import targets: internal layer paths, or bare `vscode`. */
  forbidden: readonly string[];
}

const LAYER_RULES: readonly LayerRule[] = [
  // Foundation: config never depends on a higher layer.
  { layer: 'config', forbidden: ['pi-workflow', 'chat-panel', 'services', 'webview'] },
  // Durable runtime: headless batch code — no UI, no peer coordination.
  { layer: 'pi-workflow/jobs', forbidden: ['chat-panel', 'webview', 'pi-workflow/peer'] },
  // Isolation layer: the client sandbox stays away from UI, peer and adapter.
  { layer: 'pi-workflow/sandbox', forbidden: ['chat-panel', 'webview', 'pi-workflow/peer', 'pi-workflow/pi-workflow-adapter'] },
  // Pure schemas/types: no runtime UI imports (vscode / chat-panel / webview).
  { layer: 'pi-workflow/session-host/models', forbidden: ['vscode', 'chat-panel', 'webview'] },
  { layer: 'pi-workflow/peer/models', forbidden: ['vscode', 'chat-panel', 'webview'] },
];

/**
 * Pre-existing violations, frozen as exact `from -> to` strings.
 * MEASURED EMPTY on 2026-12-26 — do NOT add entries to make a red run green:
 * fix the leak, or justify it here with the session/ticket that requires it.
 */
const BASELINE_VIOLATIONS: ReadonlySet<string> = new Set<string>([]);

/** One scanned source file (posix-style path relative to SRC_ROOT + raw source). */
interface ScannedFile { rel: string; source: string }

/** Strips block + line comments (a `//` inside a string/URL is kept). */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** Every module specifier of a source (static from-clauses, dynamic + side-effect imports). */
function specifiersOf(source: string): string[] {
  const found = new Set<string>();
  for (const m of source.matchAll(/\bfrom\s*['"]([^'"\n]+)['"]/g)) found.add(m[1]);
  for (const m of source.matchAll(/\bimport\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g)) found.add(m[1]);
  for (const m of source.matchAll(/^\s*import\s+['"]([^'"\n]+)['"]/gm)) found.add(m[1]);
  return [...found];
}

/** Resolves a relative specifier to a src-root-relative posix path (extension dropped). */
function resolveRelative(fromRel: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  return joined.replace(/\.tsx?$/, '').replace(/\.js$/, '');
}

/** Walks SRC_ROOT collecting production .ts files (no __tests__, no *.test.ts). */
function readTree(dir = SRC_ROOT, rel = ''): ScannedFile[] {
  const out: ScannedFile[] = [];
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') out.push(...readTree(dir, r));
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      out.push({ rel: r, source: fs.readFileSync(path.join(dir, rel, entry.name), 'utf-8') });
    }
  }
  return out;
}

/** The boundary violations of a file set — exact `from -> to` strings, sorted + deduped. */
function scanViolations(files: ScannedFile[]): string[] {
  const hits = new Set<string>();
  for (const file of files) {
    const source = stripComments(file.source);
    for (const rule of LAYER_RULES) {
      if (!file.rel.startsWith(`${rule.layer}/`)) continue;
      for (const spec of specifiersOf(source)) {
        const imported = spec === 'vscode' ? 'vscode' : resolveRelative(file.rel, spec);
        if (!imported) continue;
        for (const target of rule.forbidden) {
          if (imported === target || imported.startsWith(`${target}/`)) {
            hits.add(`${file.rel} -> ${imported}`);
          }
        }
      }
    }
  }
  return [...hits].sort();
}

describe('Module-boundary gate (SA4E-445)', () => {
  const tree = readTree();

  it('scans the live extension/src tree (all 5 layers populated)', () => {
    expect(tree.length, 'production .ts files found').toBeGreaterThan(100);
    for (const rule of LAYER_RULES) {
      const inLayer = tree.filter((f) => f.rel.startsWith(`${rule.layer}/`));
      expect(inLayer.length, `files under ${rule.layer}/`).toBeGreaterThan(0);
    }
  });

  it('POSITIVE CONTROL — the scanner detects a synthetic upward leak', () => {
    const synthetic: ScannedFile[] = [{
      rel: 'pi-workflow/jobs/fake.ts',
      source: "import { x } from '../peer/runtime.js';\n// import { y } from '../chat-panel/x.js'; (commented — ignored)\n",
    }];
    expect(scanViolations(synthetic)).toEqual(['pi-workflow/jobs/fake.ts -> pi-workflow/peer/runtime']);
  });

  it('ZERO new boundary violations (baseline-frozen, measured clean 2026-12-26)', () => {
    const fresh = scanViolations(tree).filter((v) => !BASELINE_VIOLATIONS.has(v));
    expect(fresh, `new module-boundary leaks:\n${fresh.join('\n')}`).toEqual([]);
  });

  it('the baseline stays honest (no stale entries masking a fixed leak)', () => {
    const live = new Set(scanViolations(tree));
    const stale = [...BASELINE_VIOLATIONS].filter((v) => !live.has(v));
    expect(stale, 'baselined violations that no longer exist — delete them').toEqual([]);
  });
});
