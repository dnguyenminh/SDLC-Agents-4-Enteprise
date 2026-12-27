/**
 * SA4E-445 — a read-only turn cannot write files through MCP bridge tools.
 *
 * Live (Antigravity session 01a2a83a, OBPM): StrategyDecider set
 * accessMode=read-only, yet `stream_write_file` wrote 4 scratch files into the
 * repo root — only `write`/`edit` were blocked.
 */
import { describe, it, expect } from 'vitest';
import {
  coordinatorGateToolCallOutcome, createCoordinatorGateState, filterToolsForAccessMode,
} from '../coordinator-tool-gate.js';

const WRITERS = ['write', 'edit', 'stream_write_file', 'embed_image', 'drawio_export_png', 'drawio_auto_layout'];
const ALLOWLIST = ['read', 'grep', 'find', 'sandbox_exec', 'mem_search', ...WRITERS];

describe('SA4E-445 read-only turn blocks every file-writing tool', () => {
  it('tool_call hook (nCtx > 16K) blocks each writer with the inline-code hint', () => {
    const state = { ...createCoordinatorGateState(ALLOWLIST), readOnly: true };
    for (const t of WRITERS) {
      const out = coordinatorGateToolCallOutcome(state, t);
      expect(out?.block, t).toBe(true);
      expect(out?.reason).toContain('["-c", "<code>"]');
    }
    expect(coordinatorGateToolCallOutcome(state, 'read')).toBeUndefined();
    expect(coordinatorGateToolCallOutcome(state, 'sandbox_exec')).toBeUndefined();
  });

  it('active-tool filter (nCtx ≤ 16K) drops every writer, keeps the readers', () => {
    expect(filterToolsForAccessMode(ALLOWLIST, 'read-only')).toEqual(['read', 'grep', 'find', 'sandbox_exec', 'mem_search']);
  });

  it('a write turn keeps every tool', () => {
    const state = createCoordinatorGateState(ALLOWLIST);
    expect(coordinatorGateToolCallOutcome(state, 'stream_write_file')).toBeUndefined();
    expect(filterToolsForAccessMode(ALLOWLIST, 'write')).toEqual(ALLOWLIST);
  });
});
