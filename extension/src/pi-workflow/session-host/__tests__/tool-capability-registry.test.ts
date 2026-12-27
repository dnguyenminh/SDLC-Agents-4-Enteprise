/**
 * SA4E-445 Contract A — capability-based read-only gate (FAIL-CLOSED).
 *
 * The old blocklist leaked: every new write tool had to be remembered.
 * The registry inverts the default — anything NOT declared 'read-only' is
 * blocked on a read-only turn, so a future `future_write_tool` that never
 * declares itself can never slip through.
 */
import { describe, it, expect } from 'vitest';
import {
  isReadOnlyTool, isAllowedInReadOnlyMode, readOnlyGateVerdict,
  TOOL_ACCESS_REGISTRY, KNOWN_MUTATING_TOOLS,
} from '../tool-capability-registry.js';
import { filterToolsForAccessMode, coordinatorGateToolCallOutcome, createCoordinatorGateState } from '../coordinator-tool-gate.js';
import { isWellFormedDenial, NEXT_STEP_MARKER } from '../denial-message.js';

/** A hypothetical future write tool that NEVER declares itself (the leak test). */
const FUTURE_WRITE_TOOL = 'future_write_tool';

describe('Contract A — tool-capability-registry (fail-closed)', () => {
  it('allows every PROVEN read-only tool', () => {
    for (const tool of [
      'read', 'ls', 'find', 'grep', 'code_search', 'get_file_skeleton',
      'read_code_block', 'mem_search', 'peer_list', 'peer_status', 'peer_wait',
      'worker_findings_recall', 'get_curated_context', 'find_tools',
    ]) {
      expect(isReadOnlyTool(tool), tool).toBe(true);
      expect(readOnlyGateVerdict(tool), tool).toBeUndefined();
    }
  });

  it('blocks every KNOWN mutating tool', () => {
    for (const tool of ['write', 'edit', 'stream_write_file', 'drawio_export_png', 'bash']) {
      expect(isReadOnlyTool(tool), tool).toBe(false);
      expect(readOnlyGateVerdict(tool), tool).toBeDefined();
    }
  });

  it('FAIL-CLOSED: an UNDECLARED future tool is blocked', () => {
    expect(TOOL_ACCESS_REGISTRY[FUTURE_WRITE_TOOL]).toBeUndefined();
    expect(isReadOnlyTool(FUTURE_WRITE_TOOL)).toBe(false);
    expect(readOnlyGateVerdict(FUTURE_WRITE_TOOL)).toBeDefined();
    expect(readOnlyGateVerdict(FUTURE_WRITE_TOOL)).toContain('UNDECLARED');
  });

  it('registry never contains a mutating tool by mistake', () => {
    for (const name of Object.keys(TOOL_ACCESS_REGISTRY)) {
      expect(KNOWN_MUTATING_TOOLS.has(name), name).toBe(false);
    }
  });
});

describe('Contract A — filterToolsForAccessMode (fail-closed allowlist filter)', () => {
  it('read-only: keeps only declared read-only tools', () => {
    const out = filterToolsForAccessMode(
      ['read', 'grep', 'write', 'edit', 'stream_write_file', FUTURE_WRITE_TOOL, 'mem_search'],
      'read-only',
    );
    expect(out).toEqual(['read', 'grep', 'mem_search']);
  });

  it('read-only: an unknown tool is REMOVED (fail-closed, never leaked)', () => {
    const out = filterToolsForAccessMode(['totally_new_bridge_tool'], 'read-only');
    expect(out).toEqual([]);
  });

  it('write mode: returns the FULL allowlist as a copy', () => {
    const allowlist = ['read', 'write', FUTURE_WRITE_TOOL];
    const out = filterToolsForAccessMode(allowlist, 'write');
    expect(out).toEqual(allowlist);
    expect(out).not.toBe(allowlist);
  });

  it('undefined accessMode: returns the FULL allowlist (unchanged behavior)', () => {
    const allowlist = ['read', 'write'];
    expect(filterToolsForAccessMode(allowlist, undefined)).toEqual(allowlist);
  });
});

describe('Contract A — coordinatorGateToolCallOutcome (read-only hook verdict)', () => {
  const state = createCoordinatorGateState(['read', 'write']);

  it('read-only: blocks a mutating tool with the 3-part message', () => {
    const out = coordinatorGateToolCallOutcome({ ...state, readOnly: true }, 'write');
    expect(out?.block).toBe(true);
    expect(out?.reason).toContain("'write'");
    expect(out?.reason).toContain("accessMode is 'read-only'");
    expect(out?.reason).toContain('Next:');
  });

  it('read-only: blocks the UNDECLARED future tool (fail-closed)', () => {
    const out = coordinatorGateToolCallOutcome({ ...state, readOnly: true }, FUTURE_WRITE_TOOL);
    expect(out?.block).toBe(true);
    expect(out?.reason).toContain('UNDECLARED');
    expect(out?.reason).toContain('Next:');
  });

  it('read-only: ALLOWS a declared read-only tool', () => {
    expect(coordinatorGateToolCallOutcome({ ...state, readOnly: true }, 'read')).toBeUndefined();
  });

  it('write mode: no read-only blocking (gate-closed path unchanged)', () => {
    expect(coordinatorGateToolCallOutcome(state, 'write')).toBeUndefined();
  });
});

describe('Contract A — the mandated tool classes (SA4E-445 task list)', () => {
  const state = createCoordinatorGateState(['read', 'write']);

  it('the generic escape hatch execute_dynamic_tool is BLOCKED (fail-closed, undeclared)', () => {
    expect(TOOL_ACCESS_REGISTRY['execute_dynamic_tool']).toBeUndefined();
    expect(isAllowedInReadOnlyMode('execute_dynamic_tool')).toBe(false);
    const out = coordinatorGateToolCallOutcome({ ...state, readOnly: true }, 'execute_dynamic_tool');
    expect(out?.block).toBe(true);
    expect(out?.reason).toContain('UNDECLARED');
  });

  it('sandbox_exec is sandbox-gated: ALLOWED on a read-only turn (approval-gated next step)', () => {
    expect(TOOL_ACCESS_REGISTRY['sandbox_exec']).toBe('sandbox-gated');
    expect(isAllowedInReadOnlyMode('sandbox_exec')).toBe(true);
    expect(coordinatorGateToolCallOutcome({ ...state, readOnly: true }, 'sandbox_exec')).toBeUndefined();
    expect(filterToolsForAccessMode(['sandbox_exec'], 'read-only')).toEqual(['sandbox_exec']);
  });

  it('every reader the task lists stays allowed', () => {
    for (const tool of ['read', 'ls', 'find', 'grep', 'code_search', 'get_file_skeleton', 'read_code_block', 'mem_search', 'peer_list', 'peer_status', 'peer_wait', 'worker_findings_recall']) {
      expect(isAllowedInReadOnlyMode(tool), tool).toBe(true);
    }
  });

  it('the read-only verdict carries the sandbox next-step hint and passes the Contract B check', () => {
    const out = coordinatorGateToolCallOutcome({ ...state, readOnly: true }, 'write');
    expect(out?.reason).toContain('["-c", "<code>"]');
    expect(isWellFormedDenial(out?.reason)).toBe(true);
    expect(out?.reason).toContain(NEXT_STEP_MARKER);
  });

  // SA4E-445 (live session 01a2aea7): peer_send sends a coordination message
  // to another agent tab — it NEVER writes a workspace file directly.
  it('peer_send AND every peer coordination tool are declared read-only', () => {
    for (const tool of ['peer_list', 'peer_agents', 'peer_status', 'peer_wait', 'peer_cancel', 'peer_send']) {
      expect(TOOL_ACCESS_REGISTRY[tool], tool).toBe('read-only');
      expect(isReadOnlyTool(tool), tool).toBe(true);
      expect(readOnlyGateVerdict(tool), tool).toBeUndefined();
      expect(filterToolsForAccessMode([tool], 'read-only')).toEqual([tool]);
    }
  });
});
