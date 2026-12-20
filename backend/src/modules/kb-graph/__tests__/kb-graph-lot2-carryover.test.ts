/**
 * SA4E-461 Lot 2 carry-over guard — §5.7.9 deviation-1 (Security §8.2).
 *
 * Lot 1 deviation-1: `searchNodes` projectId stayed a RUNTIME guard (the
 * facade `service/index.ts` is 223 lines — over the 200-line size gate; a
 * compile-time REQUIRED param would cascade the facade signature + every
 * call site). The Lot 2 condition: harden to compile-time REQUIRED **or**
 * record the runtime guard as the sole defence + add a grep/lint guard
 * against new call sites dropping the projectId.
 *
 * THIS FILE IS THE LATTER (recorded decision): the facade stays untouched
 * (minimal regression surface on a Security-verified file), the impl keeps
 * the fail-closed runtime guard, and the static scan below fails when a NEW
 * call site drops the projectId argument. GraphLeg (Lot 2) calls the impl
 * directly with its own REQUIRED-param contract.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(HERE, '../../..'); // backend/src

/** The impl + facade files of the searchNodes family. */
const GRAPH_QUERIES = path.join(SRC_ROOT, 'modules/kb-graph/service/graph-queries.ts');
const SERVICE_FACADE = path.join(SRC_ROOT, 'modules/kb-graph/service/index.ts');
const GRAPH_LEG = path.join(SRC_ROOT, 'modules/memory/engine/hybrid/legs/GraphLeg.ts');

describe('SA4E-461 carry-over — searchNodes projectId defence (§5.7.9 deviation-1)', () => {
  it('UT-CO-01: the impl keeps the fail-closed runtime guard', () => {
    const source = fs.readFileSync(GRAPH_QUERIES, 'utf8');
    expect(source).toContain('searchNodes called without projectId');
    // The guard refuses (returns []) instead of running an unfiltered query.
    expect(source).toMatch(/if \(!projectId\)[\s\S]{0,200}return \[\]/);
    // The project clause is ALWAYS applied (no `if (projectId)` optional form).
    expect(source).toContain("clauses.push('project_id = ?')");
  });

  it('UT-CO-02: the facade delegates with the projectId positional argument', () => {
    const source = fs.readFileSync(SERVICE_FACADE, 'utf8');
    expect(source).toContain('searchNodesImpl(this.db, query, type, tier, limit, projectId)');
  });

  it('UT-CO-03: GraphLeg carries its own REQUIRED-param contract', () => {
    const source = fs.readFileSync(GRAPH_LEG, 'utf8');
    expect(source).toContain('if (!projectId)');
    expect(source).toContain('GRAPH_LEG_CANDIDATE_WINDOW, projectId');
  });

  it('UT-CO-04: every production searchNodes call site passes the projectId', () => {
    // Static scan (the grep/lint guard of the recorded decision): every
    // `.searchNodes(` / `searchNodesImpl(` call in PRODUCTION sources passes
    // the full argument list (the impl takes 6 params; the facade 5). Test
    // files are exempt (they legitimately exercise the fail-closed guard).
    const violations: string[] = [];
    for (const file of listProductionTsFiles(SRC_ROOT)) {
      const source = fs.readFileSync(file, 'utf8');
      for (const call of extractCalls(source, /searchNodesImpl\(|\.searchNodes\(/g)) {
        const isImpl = call.name === 'searchNodesImpl';
        const expectedArgs = isImpl ? 6 : 5;
        if (countTopLevelArgs(call.args) < expectedArgs) {
          violations.push(`${path.relative(SRC_ROOT, file)}: ${call.name}(${call.args.trim().slice(0, 60)}…)`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});

/** A call site extracted from the source. */
interface CallSite { name: string; args: string; }

/**
 * Extract every call site of the given patterns — balanced-paren scan so
 * multi-line calls are captured whole.
 */
function extractCalls(source: string, pattern: RegExp): CallSite[] {
  const calls: CallSite[] = [];
  const re = new RegExp(pattern.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const open = source.indexOf('(', match.index);
    const name = source.slice(match.index, open);
    let depth = 1;
    let i = open + 1;
    while (i < source.length && depth > 0) {
      const ch = source[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      i++;
    }
    calls.push({ name: name.split('.').pop() ?? name, args: source.slice(open + 1, i - 1) });
  }
  return calls;
}

/** Count the top-level comma-separated arguments (empty list => 0). */
function countTopLevelArgs(args: string): number {
  const trimmed = args.trim();
  if (trimmed === '') return 0;
  let depth = 0;
  let count = 1;
  for (const ch of trimmed) {
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) count++;
  }
  return count;
}

/** Every production .ts file under src (test files exempt — they exercise the guard). */
function listProductionTsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '__tests__' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listProductionTsFiles(full));
    else if (entry.name.endsWith('.ts')) files.push(full);
  }
  return files;
}
