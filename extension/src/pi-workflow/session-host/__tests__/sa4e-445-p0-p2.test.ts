/**
 * SA4E-445 — S3 hard-stop + P0 evidence harvest + P2 read-only worker loadout.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepetitiveToolCallGuard } from '../repetitive-tool-call-guard.js';
import { ToolActivityDigest } from '../turn-tool-digest.js';
import { getOrCreateEvidenceStore, clearAllEvidenceStores } from '../session-evidence-store.js';
import { getSessionToolLoadout } from '../../session-host/loadout.js';

describe('SA4E-445 S3 — guard re-arms after a CHECKPOINT trip, hard-stops on a doom loop', () => {
  it('re-arms the guard after TOOL_BUDGET_REACHED so the next batch is watched', () => {
    const guard = createRepetitiveToolCallGuard({}, {}, { maxToolCalls: 2, enforceTurnBudgets: true });
    guard.observe({ type: 'tool_execution_end', toolCallId: 'a', toolName: 'read', result: 'x' });
    guard.observe({ type: 'tool_execution_end', toolCallId: 'b', toolName: 'read', result: 'x' });
    expect(guard.isTripped()).toBe(true);
    expect(guard.isBatchBudgetReached?.()).toBe(true);

    // The framework continues the turn (next batch / synthesis) → beginBatch re-arms.
    guard.beginBatch!();
    expect(guard.isTripped()).toBe(false);
    // The next batch gets a FRESH per-batch call budget.
    guard.observe({ type: 'tool_execution_end', toolCallId: 'c', toolName: 'read', result: 'x' });
    expect(guard.isTripped()).toBe(false);
  });

  it('keeps the HARD STOP after a doom-loop trip (no re-arm)', () => {
    const guard = createRepetitiveToolCallGuard({}, {}, {});
    for (let i = 1; i <= 3; i++) {
      guard.observe({
        type: 'tool_execution_end', toolCallId: `c${i}`, toolName: 'sandbox_exec',
        args: { cmd: `npm test --filter ${i}` },
        result: 'Sandbox execution denied (HTTP 403): EXECUTABLE_NOT_ALLOWED',
      });
    }
    expect(guard.isTripped()).toBe(true);
    expect(guard.isBatchBudgetReached?.()).toBe(false);
    guard.beginBatch!();
    expect(guard.isTripped()).toBe(true);
  });

  it('never trips the headroom brake on PROSE (the final report must survive)', () => {
    const guard = createRepetitiveToolCallGuard({}, {}, { usableTokens: 100, tokenHeadroomRatio: 0.5, enforceTurnBudgets: true });
    for (let i = 0; i < 20; i++) {
      guard.observe({
        type: 'message_update',
        assistantMessageEvent: { type: 'text_delta', delta: 'x'.repeat(40) },
      });
    }
    expect(guard.isTripped()).toBe(false);
  });
});

describe('SA4E-445 P0 — evidence harvest from read/grep/ls', () => {
  let ws = '';
  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-harvest-'));
    clearAllEvidenceStores();
  });
  afterEach(() => {
    clearAllEvidenceStores();
    try { fs.rmSync(ws, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('harvests a successful read result (P0: content must survive eviction)', () => {
    const digest = new ToolActivityDigest('tab-read', ws);
    digest.observeEnd({
      type: 'tool_execution_end', toolCallId: 'c1', toolName: 'read',
      result: 'export function broken() { throw new Error("boom"); }',
    });
    const records = getOrCreateEvidenceStore('tab-read', ws).getEvidence();
    expect(records).toHaveLength(1);
    expect(records[0].description).toContain('broken');
  });

  it('harvests grep output', () => {
    const digest = new ToolActivityDigest('tab-grep', ws);
    digest.observeEnd({
      type: 'tool_execution_end', toolCallId: 'c1', toolName: 'grep',
      result: 'src/a.ts:10: function legacyHelper() {}',
    });
    expect(getOrCreateEvidenceStore('tab-grep', ws).getEvidence()).toHaveLength(1);
  });

  it('does NOT harvest an errored read', () => {
    const digest = new ToolActivityDigest('tab-err', ws);
    digest.observeEnd({
      type: 'tool_execution_end', toolCallId: 'c1', toolName: 'read', isError: true, result: 'boom',
    });
    expect(getOrCreateEvidenceStore('tab-err', ws).getEvidence()).toHaveLength(0);
  });
});

describe('SA4E-445 P2 — read-only review workers get no mutating tools', () => {
  it('strips write/edit/shell for a read-only peer worker', () => {
    const tools = getSessionToolLoadout('/ws', { isPeerWorker: true, readOnly: true });
    // SA4E-445 Z1: a read-only peer worker is a LEAF — it reads TARGETED line
    // ranges (read_code_block), never whole files (the whole-file `read` is
    // what flooded the 16K worker context and got evicted).
    expect(tools).toContain('read_code_block');
    expect(tools).not.toContain('read');
    expect(tools).not.toContain('write');
    expect(tools).not.toContain('edit');
    expect(tools).not.toContain('powershell');
    expect(tools).not.toContain('bash');
    expect(tools).not.toContain('sandbox_exec');
  });

  it('keeps write/edit/shell for a normal (non read-only) worker', () => {
    const tools = getSessionToolLoadout('/ws', { isPeerWorker: true });
    expect(tools).toContain('write');
    expect(tools).toContain('edit');
  });

  it('keeps write/edit for the coordinator tab', () => {
    const tools = getSessionToolLoadout('/ws', {});
    expect(tools).toContain('write');
    expect(tools).toContain('edit');
  });
});
