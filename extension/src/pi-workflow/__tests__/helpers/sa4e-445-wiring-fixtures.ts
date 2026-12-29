/**
 * SA4E-445 — the FIXTURES of the Tầng 1.5 pipeline-wiring suite.
 *
 * The suite itself stays inside the 200-line repo budget because the fixtures
 * live here (same pattern as the other `__tests__/helpers/` modules).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { vi } from 'vitest';
import type { WorkerFindingMeta } from '../../session-host/worker-findings-types.js';

/** The module of the 3 coverage batches of the live run. */
export const MODULE = 'backend/src/modules/pega/expression';
/** The semantic file the live finding cited (a REAL file in the temp workspace). */
export const SEMANTIC_FILE = 'backend/src/modules/pega/semantic/analyzer-declare.ts';
/** The 4 cited lines (23..26) of that file. */
export const SEMANTIC_LINES = [
  '    for (const input of inputs) {',
  '      dataFlow.push({ input, transform: expression, output: targetProp || name });',
  '    }',
  "    dataFlow.push({ input: inputs.join(', ') || 'unknown', transform: expression, output: targetProp || name });",
];
/** The live report (the citation + the fenced code + the prose example). */
export const LIVE_REPORT = [
  `FINDING F-01: \`${SEMANTIC_FILE}:23-26\` — the loop pushes one data-flow entry per input.`,
  '```ts',
  '23:     for (const input of inputs) {',
  '24:       dataFlow.push({ input, transform: expression, output: targetProp || name });',
  '25:     }',
  "26:     dataFlow.push({ input: inputs.join(', ') || 'unknown', transform: expression, output: targetProp || name });",
  '```',
  'The refs are joined (e.g. `#a + #b + #a`).',
  'FINDINGS: 1',
].join('\n');
/** The report of the lost KB entry (the local copy on disk). */
export const LOST_REPORT = 'FINDING F-01: `src/real.ts:1` — `realGuard()` misses the null check.';
/** The provider error of the live run (the REAL window is 16384). */
export const OVERFLOW = '400 exceed_context_size_error: 11482 > 16384';
/** The meta of the live worker (2 host-verified findings). */
export const META: WorkerFindingMeta = {
  sessionId: 'tab-wiring', role: 'dev-agent', scope: 'dev-agent → backend', round: 1,
  verifier: false, verifiedCount: 2,
};

/** A KB whose mem_get is DOWN (the live 13:54Z outage). */
export function brokenKb() {
  return {
    callTool: vi.fn(async (name: string) => {
      if (name === 'mem_get') throw new TypeError('fetch failed');
      return '';
    }),
  };
}

/** A KB: mem_ingest → sequential ids; mem_get → the stored body. */
export function fakeKb() {
  const store = new Map<number, string>();
  let next = 10;
  return {
    store,
    callTool: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'mem_ingest') {
        store.set(++next, String(args.content));
        return `Knowledge entry created: id=${next}, type=WORKER_FINDING`;
      }
      if (name === 'mem_get') return `#${args.id} [WORKER_FINDING]\n${store.get(Number(args.id)) ?? ''}`;
      return '';
    }),
  };
}

/** Write the cited file (lines 23..26 carry the live code). */
function seedSemanticFile(ws: string): void {
  const abs = path.join(ws, SEMANTIC_FILE);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const filler = Array.from({ length: 22 }, (_, i) => `// filler line ${i + 1}`);
  fs.writeFileSync(abs, [...filler, ...SEMANTIC_LINES, '// tail'].join('\n'), 'utf8');
}

/** A fresh workspace with the cited file seeded. */
export function seedWorkspace(): string {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-wiring-'));
  seedSemanticFile(ws);
  return ws;
}

/** Seed the index row + the local copy of the lost entry. */
export function seedLostEntry(ws: string): string {
  const dir = path.join(ws, '.code-intel', 'sessions', 'tab-lost', 'findings');
  fs.mkdirSync(dir, { recursive: true });
  const localPath = path.join(dir, 'findings-r1-653498.md');
  fs.writeFileSync(localPath, LOST_REPORT, 'utf8');
  const index = path.join(ws, '.code-intel', 'sessions', 'tab-lost', 'worker-findings-index.json');
  fs.writeFileSync(index, JSON.stringify({
    entries: [{
      kbId: 653498, role: 'dev-agent', scope: 'dev-agent → backend', round: 1,
      verifier: false, chars: LOST_REPORT.length, createdAt: '2026-12-05T13:00:00.000Z',
      localPath, verifiedCount: 2, taskKbId: null,
    }],
  }), 'utf8');
  return localPath;
}

/** The 3 coverage batches of the live run (the SAME module, different files). */
export function batchScopes(): string[] {
  return ['ExprOperators.ts', 'expressionTypes.ts', 'PegaExpressionEvaluator.ts']
    .map((f) => `${MODULE}#files=${MODULE}/${f}`);
}
