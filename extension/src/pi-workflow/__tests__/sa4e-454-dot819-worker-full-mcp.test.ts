/**
 * SA4E-454 dot 8.7.19 — a PEER WORKER keeps the FULL MCP set (user decision),
 * not the 2-tool leaf pair. Live observation (session `ed4290e4`): workers never
 * called an MCP tool because the leaf filter kept only code_search+mem_search
 * (and the bridge sometimes didn't reach the worker at all). The worker now
 * coordinates + recalls findings like the root.
 */
import { describe, it, expect } from 'vitest';
import { filterBridgeTools } from '../session-host/loadout-tool-pools.js';
import type { AgentTool } from '@earendil-works/pi-agent-core';

const tool = (name: string): AgentTool => ({ name } as AgentTool);
const FULL = [
  tool('code_search'), tool('mem_search'), tool('find_tools'),
  tool('execute_dynamic_tool'), tool('jira_get_issue'), tool('get_curated_context'),
];

describe('dot 8.7.19/8.7.22 — peer worker full MCP set on EVERY window (fair vs large-context)', () => {
  it('isPeerWorker on a NON-compact window keeps EVERY bridge tool', () => {
    const kept = filterBridgeTools(FULL, { hasEnginePin: true, leafWorker: true, compactProfile: false, isPeerWorker: true });
    expect(kept.map((t) => t.name).sort()).toEqual(FULL.map((t) => t.name).sort());
  });

  it('isPeerWorker on the COMPACT (16K) profile ALSO keeps the full set (fair — compaction+cap make it fit)', () => {
    const kept = filterBridgeTools(FULL, { hasEnginePin: true, leafWorker: true, compactProfile: true, isPeerWorker: true });
    expect(kept.map((t) => t.name).sort()).toEqual(FULL.map((t) => t.name).sort());
  });

  it('a non-peer LEAF still keeps only code_search + mem_search', () => {
    const kept = filterBridgeTools(FULL, { hasEnginePin: true, leafWorker: true, compactProfile: true, isPeerWorker: false });
    expect(kept.map((t) => t.name).sort()).toEqual(['code_search', 'mem_search']);
  });

  it('a non-peer non-leaf on a big window keeps the full set too', () => {
    const kept = filterBridgeTools(FULL, { hasEnginePin: true, leafWorker: false, compactProfile: false, isPeerWorker: false });
    expect(kept.map((t) => t.name).sort()).toEqual(FULL.map((t) => t.name).sort());
  });
});