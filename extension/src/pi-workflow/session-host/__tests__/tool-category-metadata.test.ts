/**
 * SA4E-445 Wave 2 — INVARIANT TEST for the consolidated tool-category metadata.
 *
 * Every duplicated handwritten tool `Set` now derives from ONE table
 * (`TOOL_CATEGORY_METADATA` in tool-capability-registry.ts). This suite pins:
 *   1. every categorized tool name is declared in the access registry (no typos,
 *      no undeclared tools slipping past the fail-closed gate);
 *   2. every category's exact membership (byte-equivalent to the old Sets);
 *   3. the derived Set is cached/stable and all consumers import the metadata
 *      rather than re-declaring a literal Set.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TOOL_CATEGORY_METADATA,
  toolsWithCategory,
  hasToolCategory,
  categorizedToolsAreDeclared,
} from '../tool-capability-registry.js';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

describe('Wave 2 — tool-category metadata invariants', () => {
  it('every categorized tool is declared in the access registry (or known mutating)', () => {
    expect(categorizedToolsAreDeclared()).toEqual([]);
  });

  it('pins all 10 categories with their exact legacy membership', () => {
    expect(Object.keys(TOOL_CATEGORY_METADATA).sort()).toEqual([
      'dedupeExempt', 'evidenceInUse', 'failureLoopExempt', 'fileIdentity',
      'harvest', 'pathArgReader', 'progressSearchOrRead',
      'repeatHardStopExempt', 'scopePath', 'search',
    ]);
    expect([...toolsWithCategory('pathArgReader')]).toEqual(['read', 'read_code_block']);
    expect([...toolsWithCategory('fileIdentity')]).toEqual(['read', 'ls']);
    expect([...toolsWithCategory('search')]).toEqual(['find', 'grep', 'ls']);
    expect([...toolsWithCategory('repeatHardStopExempt')]).toEqual(['peer_wait', 'peer_status', 'peer_list', 'peer_agents']);
    expect([...toolsWithCategory('evidenceInUse')]).toEqual(['read_code_block', 'read', 'worker_findings_recall']);
    expect(toolsWithCategory('scopePath').has('write')).toBe(true);
    expect(toolsWithCategory('dedupeExempt').has('peer_wait')).toBe(true);
    expect(toolsWithCategory('harvest').has('get_module_context')).toBe(true);
    expect(toolsWithCategory('progressSearchOrRead').has('mem_search')).toBe(true);
    expect(toolsWithCategory('failureLoopExempt').has('submit_finding')).toBe(true);
  });

  it('toolsWithCategory returns a stable cached Set and hasToolCategory agrees', () => {
    const first = toolsWithCategory('pathArgReader');
    expect(toolsWithCategory('pathArgReader')).toBe(first);
    expect(hasToolCategory('pathArgReader', 'read')).toBe(true);
    expect(hasToolCategory('pathArgReader', 'grep')).toBe(false);
  });

  it('NO consumer re-declares a literal Set for a consolidated category', () => {
    // The exact legacy literals that were consolidated — none may reappear.
    const forbidden = [
      /new Set\(\['read',\s*'read_code_block'\]\)/,
      /new Set\(\['read',\s*'ls'\]\)/,
      /new Set\(\['find',\s*'grep',\s*'ls'\]\)/,
      /new Set\(\['peer_wait',\s*'peer_status',\s*'peer_list',\s*'peer_agents'\]\)/,
      /new Set\(\['read_code_block',\s*'read',\s*'worker_findings_recall'\]\)/,
    ];
    const consumers = [
      'session-host/read-call-range.ts',
      'session-host/tool-feedback-dedupe.ts',
      'session-host/scope-batch-guard.ts',
      'session-host/tool-feedback-extension.ts',
      'session-host/result-repeat-dedupe.ts',
      'session-host/turn-tool-digest.ts',
      'session-host/repetitive-guard-observers.ts',
      'session-host/repetitive-tool-call-detector.ts',
      'turn-budget/read-target.ts',
      'transcript-compaction/evidence-compactor.ts',
    ];
    for (const rel of consumers) {
      const src = fs.readFileSync(path.join(SRC_ROOT, 'pi-workflow', rel), 'utf8');
      expect(src, `${rel} imports the metadata`).toContain('toolsWithCategory');
      for (const re of forbidden) expect(src, `${rel}: no handwritten duplicate Set`).not.toMatch(re);
    }
  });
});
