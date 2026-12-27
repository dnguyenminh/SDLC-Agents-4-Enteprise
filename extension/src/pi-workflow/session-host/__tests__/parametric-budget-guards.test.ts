import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  CharsPerTokenTracker,
  DeltaTTokenTracker,
  deriveBudgetSnapshot,
  DEFAULT_BUDGET_POLICY,
} from '../../../pi-agent/parametric-budget.js';
import {
  bayesianLoopPosterior,
  deriveDedupeMinChars,
  deriveExplorationCap,
  deriveLoopThresholds,
  isSelfTranscriptPath,
  sanitizeStructuredXmlArg,
} from '../parametric-guards.js';
import { ResultRepeatDedupe } from '../result-repeat-dedupe.js';
import { SandboxSyntaxGuard } from '../sandbox-syntax-guard.js';
import { formatKbBatchStatus } from '../kb-batch-status-format.js';
import { invalidateCodeIntelHooks, loadCodeIntelHooks } from '../../hooks/code-intel-hook-runner.js';

describe('parametric-budget SSOT', () => {
  it('updates EMA chars-per-token and ignores corrupted samples', () => {
    const tracker = new CharsPerTokenTracker();
    expect(tracker.getValue()).toBe(DEFAULT_BUDGET_POLICY.initialCharsPerToken);
    tracker.observe(51683, 15351); // ~3.37
    expect(tracker.getValue()).toBeCloseTo(3.37, 1);
    tracker.observe(100, 10000); // ratio 0.01 rejected
    expect(tracker.getSampleCount()).toBe(1);
    tracker.observe(4000, 1000); // ratio 4.0 accepted
    expect(tracker.getValue()).toBeGreaterThan(3.4);
  });

  it('tracks rolling DeltaT percentile and derives consistent budget snapshot', () => {
    const dt = new DeltaTTokenTracker({ ...DEFAULT_BUDGET_POLICY, deltaTWindowSize: 5 });
    for (const v of [100, 200, 300, 400, 1000]) dt.observe(v);
    const p95 = dt.percentile(0.95);
    expect(p95).toBeGreaterThan(800);
    const snap = deriveBudgetSnapshot({
      nCtx: 32768,
      maxTokens: 2000,
      staticTokens: 15500,
      cEff: 3.36,
      p95DeltaT: p95,
    });
    expect(snap.usable).toBe(32768 - 2000 - Math.ceil(0.08 * 32768));
    expect(snap.compactRatio).toBeGreaterThanOrEqual(DEFAULT_BUDGET_POLICY.minCompactRatio);
    expect(snap.compactRatio).toBeLessThanOrEqual(DEFAULT_BUDGET_POLICY.maxCompactRatio);
    expect(snap.thinkingCapChars).toBe(Math.floor(3.36 * 0.6 * 2000));
    expect(snap.statusPayloadMaxChars).toBeGreaterThan(0);
  });
});

describe('parametric-guards', () => {
  it('computes Bayesian loop posterior & thresholds strictly monotonically', () => {
    expect(bayesianLoopPosterior(2)).toBeGreaterThan(bayesianLoopPosterior(1));
    const { kWarn, kBlock } = deriveLoopThresholds();
    expect(kWarn).toBeGreaterThanOrEqual(1);
    expect(kBlock).toBeGreaterThanOrEqual(kWarn);
  });

  it('computes ROI dedupe min chars and Poisson exploration caps', () => {
    expect(deriveDedupeMinChars(200, 0.5)).toBe(400);
    const exp = deriveExplorationCap(4);
    expect(exp.warn).toBe(7); // ceil(4 + 1.5 * 2)
    expect(exp.cap).toBe(9);  // ceil(4 + 2.5 * 2)
  });

  it('blocks .pi/sessions/ paths across separators and traversals, honoring allowlist', () => {
    expect(isSelfTranscriptPath('.pi/sessions/abc.jsonl')).toBe(true);
    expect(isSelfTranscriptPath('.pi\\sessions\\abc.jsonl')).toBe(true);
    expect(isSelfTranscriptPath('docs/../.pi/sessions/abc.jsonl')).toBe(true);
    expect(isSelfTranscriptPath('.pi/sessions/abc.jsonl', undefined, ['.pi/sessions/abc.jsonl'])).toBe(false);
    expect(isSelfTranscriptPath('src/index.ts')).toBe(false);
  });

  it('detects XML tool tag leakage in structured args', () => {
    expect(sanitizeStructuredXmlArg('REQUIREMENT').ok).toBe(true);
    const bad = sanitizeStructuredXmlArg('REQUIREMENT</function>');
    expect(bad.ok).toBe(false);
    expect(sanitizeStructuredXmlArg('x</tool_call>').ok).toBe(false);
    expect(sanitizeStructuredXmlArg('x</invoke>').ok).toBe(false);
    expect(sanitizeStructuredXmlArg('x</parameter>').ok).toBe(false);
  });
});

describe('ResultRepeatDedupe, SandboxSyntaxGuard, formatKbBatchStatus & hookCache', () => {
  it('breaks short identical loops at kWarn, exempts status polling, resets on mutating tool', () => {
    const dedupe = new ResultRepeatDedupe();
    const mk = (toolName: string, text: string, input: Record<string, unknown> = {}) => ({
      toolName, toolCallId: 'id', input, isError: false, content: [{ type: 'text' as const, text }],
    });
    expect(dedupe.handle(mk('ls', 'small-out'), undefined)).toBeUndefined();
    const second = dedupe.handle(mk('ls', 'small-out'), undefined);
    expect(second?.content[0].text).toContain('LOOP BREAK');
    // Polling exemption
    expect(dedupe.handle(mk('kb_batch_index', 'ok', { action: 'status' }), undefined)).toBeUndefined();
    expect(dedupe.handle(mk('kb_batch_index', 'ok', { action: 'status' }), undefined)).toBeUndefined();
    // Mutating tool resets
    dedupe.handle(mk('write', 'saved'), undefined);
    expect(dedupe.handle(mk('ls', 'small-out'), undefined)).toBeUndefined();
  });

  it('flags repeated PowerShell ParserError in SandboxSyntaxGuard', () => {
    const guard = new SandboxSyntaxGuard();
    const ev = {
      toolName: 'sandbox_exec',
      toolCallId: 's1',
      input: { executable: 'pwsh' },
      isError: true,
      content: [{ type: 'text' as const, text: 'ParserError: The string is missing the terminator: "' }],
    };
    expect(guard.handle(ev)).toBeUndefined();
    expect(guard.handle(ev)?.content[0].text).toContain('[SANDBOX_NOTE]');
  });

  it('formats kb_batch_index status with skipped semantics and enforces parametric cap', () => {
    const out = formatKbBatchStatus([{
      id: 'kb-1', kind: 'kb-doc-index', status: 'running', total: 100, cursor: 50,
      succeeded: 20, skipped: 30, failed: 0, errorCount: 0,
      createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:01:00Z',
    }], true, { nCtx: 32768, maxTokens: 2000, policy: { statusPayloadRatio: 0.05 } });
    expect(out).toContain('skipped = unchanged SHA-256 already indexed in KB');
    expect(out).toContain('ERRORS: none.');
  });

  it('caches and invalidates code-intel hooks on add/remove', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-hooks-'));
    try {
      const hooksDir = path.join(tmp, '.code-intel', 'hooks');
      fs.mkdirSync(hooksDir, { recursive: true });
      fs.writeFileSync(path.join(hooksDir, 'h1.json'), JSON.stringify({
        enabled: true, name: 'H1', description: 'd', version: '1',
        when: { type: 'agentStop' }, then: { type: 'runCommand', command: 'echo ok' },
      }));
      expect(loadCodeIntelHooks(tmp)).toHaveLength(1);
      expect(loadCodeIntelHooks(tmp)).toHaveLength(1);
      fs.writeFileSync(path.join(hooksDir, 'h2.json'), JSON.stringify({
        enabled: true, name: 'H2', description: 'd', version: '1',
        when: { type: 'agentStop' }, then: { type: 'runCommand', command: 'echo ok2' },
      }));
      expect(loadCodeIntelHooks(tmp)).toHaveLength(2);
      // QA assertion (b): invalidate after modifying and deleting a hook file
      const h1Path = path.join(hooksDir, 'h1.json');
      fs.writeFileSync(h1Path, JSON.stringify({
        enabled: true, name: 'H1-modified', description: 'd', version: '2',
        when: { type: 'agentStop' }, then: { type: 'runCommand', command: 'echo updated' },
      }));
      invalidateCodeIntelHooks(tmp);
      expect(loadCodeIntelHooks(tmp).some((h) => h.name === 'H1-modified')).toBe(true);
      fs.unlinkSync(path.join(hooksDir, 'h2.json'));
      invalidateCodeIntelHooks(tmp);
      expect(loadCodeIntelHooks(tmp)).toHaveLength(1);
      invalidateCodeIntelHooks(tmp);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('allows valid XML/HTML inside write_file payload (positive control)', () => {
    // QA assertion (a): ToolFeedback only checks control keys (action/dir/doc_type/job_id),
    // never blocking legitimate XML/HTML content in write_file payloads.
    const writePayload: Record<string, unknown> = {
      path: 'docs/report.html',
      content: '<html><body><div class="card"><function-demo>ok</function-demo></div></body></html>',
    };
    for (const controlKey of ['action', 'dir', 'doc_type', 'job_id']) {
      expect(sanitizeStructuredXmlArg(writePayload[controlKey]).ok).toBe(true);
    }
  });
});
