import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sectionsOf } from '../peer/worker-compaction-block-sections.js';
import { buildWorkerCompactionBlock } from '../peer/worker-context-compaction-block.js';
import { emptyLedger, saveLedger, type LedgerEntry } from '../peer/evidence-ledger.js';

const SESSION = 'part18-b-compaction';
const PREFIX = 'src/abcdefghijklmnopqrstuvwxy';
let root = '';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-b-compact-'));
  const ledger = emptyLedger(SESSION, root);
  for (let i = 1; i <= 5; i++) {
    const file = `${PREFIX}/file${i}.ts`;
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), 'const x = 1;\n'.repeat(90));
    ledger.entries.push(entry(`e${i}`, file, true));
  }
  ledger.entries.push(entry('ghost', 'src/ghost.ts', false));
  saveLedger(ledger);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function entry(id: string, file: string, found: boolean): LedgerEntry {
  return { id, tool: 'read_code_block', kind: 'file-read', args: {}, file,
    lineStart: 1, lineEnd: 90, symbols: [], found, contentHash: found ? id : undefined, at: new Date().toISOString() };
}
function input() {
  return {
    task: `[CLAIM-CHECK TASK POINTER] taskKb=#1\nHello reviewer\nYOUR NARROW SCOPE: src ${'x'.repeat(170)}\nROLE LENS: sa-agent`,
    role: 'sa-agent', sessionId: SESSION, workspaceRoot: root, resultText: '', toolCalls: 6,
    summary: {
      source: 'llm' as const,
      decisions: Array.from({ length: 8 }, (_, i) => `src/file${(i % 5) + 1}.ts:${i + 1} — ${'decision '.repeat(18)}`),
      context: Array.from({ length: 8 }, (_, i) => `context ${i} ${'constraint '.repeat(18)}`),
    },
  };
}

describe('SA4E-445 JJ4 — compaction objective and file priority', () => {
  it('uses the hydrated scope-style objective instead of a greeting or pointer', () => {
    const sections = sectionsOf(input());
    const objective = sections.find((s) => s.title === 'Objective');
    expect(objective?.lines[0]).toMatch(/^YOUR NARROW SCOPE: src /);
    expect(objective?.lines[0]).not.toContain('TASK POINTER');
  });

  it('keeps all five real files when a long digest competes for the block budget', () => {
    const block = buildWorkerCompactionBlock(input());
    for (let i = 1; i <= 5; i++) expect(block).toContain(`${PREFIX}/file${i}.ts`);
    expect(sectionsOf(input()).find((s) => s.title === 'Relevant Files')?.priority).toBe(75);
  });
});

describe('SA4E-445 P1 — Relevant Files excludes failed ghost reads', () => {
  it('keeps Work State and Relevant Files at the same five successful reads', () => {
    const block = buildWorkerCompactionBlock({ ...input(), summary: undefined });
    expect(block).toContain('Completed: 5 file(s) read');
    // SA4E-445 Vòng 6.2.2 (HM6): the assertion is now SCOPED to the
    // `Relevant Files` section — the section this test is about. The ghost
    // read now shows up in `Important Context` (requirement C: the failed
    // tool calls of the ledger are facts the next turn must not lose).
    const relevant = block.slice(block.indexOf('Relevant Files'));
    const relevantSection = relevant.slice(0, relevant.indexOf('Important Context'));
    expect(relevantSection).not.toContain('src/ghost.ts');
    expect(relevantSection).not.toContain('size unknown; missing: none');
    expect(block.slice(block.indexOf('Important Context'))).toContain('src/ghost.ts');
  });
});
