import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { forcedSynthesisPrompt, WORKER_SYNTHESIS_DIRECT_PROMPT } from '../peer/worker-thinking-cap.js';
import { synthesisPromptFor } from '../peer/worker-work-loop-merge.js';
import { runSynthesisTurn } from '../peer/worker-synthesis-turn.js';
import { emptyLedger, saveLedger, type LedgerEntry } from '../peer/evidence-ledger.js';
import { clearTempKbStore, getOrCreateTempKbStore } from '../session-host/temp-kb-compaction-store.js';
import type { WorkerLoopSessionContext, WorkerLoopState, WorkerTurnResult } from '../peer/worker-work-loop-types.js';

const SESSION = 'part18-b-forced';
let root = '';
let ctx: WorkerLoopSessionContext;
let result: WorkerTurnResult;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-b-forced-'));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'other'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/a.ts'), 'const a = 1;\n'.repeat(20));
  fs.writeFileSync(path.join(root, 'other/b.ts'), 'const b = 1;\n');
  ctx = { sessionId: SESSION, workspaceRoot: root, scope: 'src' };
  clearTempKbStore(SESSION);
  seedLedger();
  result = { text: '', toolCalls: [
    { name: 'mem_search', arguments: { query: 'a' } },
    { name: 'read_code_block', arguments: { file_path: 'src/a.ts' } },
    { name: 'code_search', arguments: { query: 'a' } },
    { name: 'read_code_block', arguments: { file_path: './src/a.ts' } },
    { name: 'read_code_block', arguments: { file_path: 'other/b.ts' }, isError: true, result: 'OUT_OF_SCOPE' },
  ] };
});
afterEach(() => {
  clearTempKbStore(SESSION);
  fs.rmSync(root, { recursive: true, force: true });
});

function entry(id: string, file: string, found: boolean): LedgerEntry {
  return { id, tool: 'read_code_block', kind: 'file-read', args: {}, file,
    lineStart: 1, lineEnd: 20, symbols: [], found, contentHash: found ? id : undefined, at: new Date().toISOString() };
}
function seedLedger(): void {
  const ledger = emptyLedger(SESSION, root);
  ledger.entries.push(entry('a', 'src/a.ts', true), entry('b', 'other/b.ts', false));
  saveLedger(ledger);
}
function seedDigest(): void {
  getOrCreateTempKbStore(SESSION, root).offload({
    sessionId: SESSION, workspaceRoot: root, sourceKey: 'digest', kind: 'thinking', turnIndex: 1,
    rawContent: 'analysis', digest: 'confirmed digest fact', fileLineRefs: ['src/a.ts:1-20'],
    verifiedFacts: ['confirmed digest fact'], deadEnds: [],
  });
}
function loopState(): WorkerLoopState {
  return { result: { ...result, text: '' }, totalTools: 5, checkpoints: 0, startedAt: Date.now() };
}

describe('SA4E-445 JJ7 — synthesis file lists are clean and verified', () => {
  it('dedupes reads and excludes searches and OUT_OF_SCOPE failures', () => {
    const prompt = synthesisPromptFor(result, ctx);
    expect(prompt.match(/read\(src\/a\.ts\)/g)).toHaveLength(1);
    expect(prompt).not.toContain('mem_search(');
    expect(prompt).not.toContain('code_search(');
    expect(prompt).not.toContain('other/b.ts');
    expect(prompt).toContain('Do NOT cite lines you cannot currently see');
  });
});

describe('SA4E-445 JJ28 — forced turn re-injects the compacted digest', () => {
  it('shares the Temp-KB digest and verified tool trace with the forced prompt', () => {
    seedDigest();
    const prompt = forcedSynthesisPrompt({ result, sessionCtx: ctx, scope: 'src' });
    expect(prompt).toContain('[TEMP-KB COMPACTED CONTEXT');
    expect(prompt).toContain('confirmed digest fact');
    expect(prompt).toContain('VERIFIED EXISTING files');
  });

  it('wires the shared digest into the actual forced turn', async () => {
    seedDigest();
    const prompts: string[] = [];
    const host = { promptTurn: vi.fn(async (text: string) => {
      prompts.push(text);
      return prompts.length === 1 ? { text: '', stopReason: 'length', toolCalls: [] }
        : { text: 'src/a.ts reviewed\nFINDINGS: 0', toolCalls: [] };
    }) };
    expect(await runSynthesisTurn(host, loopState(), { turnOrigin: 'peer' }, undefined, undefined, ctx)).toBe(true);
    expect(prompts[1]).toContain('[TEMP-KB COMPACTED CONTEXT');
    expect(prompts[1]).toContain('VERIFIED EXISTING files');
  });
});

describe('SA4E-445 Q5 — the forced report has a zero-finding branch', () => {
  it('disables tools and allows an honest FINDINGS: 0 report', () => {
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).toContain('Tools are DISABLED');
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).toContain('NO accepted finding');
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).toContain('FINDINGS: 0');
    expect(WORKER_SYNTHESIS_DIRECT_PROMPT).toContain('Never invent a citation');
  });
});
