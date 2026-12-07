/**
 * SA4E-445 — UAT FOLLOW-UP FIX BLUEPRINT (part g): Y4, Y6, Y7.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { extractCitations } from '../peer/finding-citations.js';
import { sanitizeReport } from '../peer/report-sanitize.js';
import { verifyFinding } from '../peer/finding-verify.js';
import { mapAgentEvent } from '../pi-event-mapper.js';
import { useFollowupFixtures } from './helpers/sa4e-445-followup-fixtures.js';

useFollowupFixtures();

const REPO = path.resolve(__dirname, '../../../..');

// ── Y4 ───────────────────────────────────────────────────────────────────────
describe('Y4 — honest denials / zero claims are never flagged as fabricated', () => {
  it('extractCitations ignores a "did not read … failed ENOENT" line', async () => {
    const c = extractCitations('Did not read e2e/src/__tests__/helpers/mocks.ts \u2014 failed ENOENT');
    expect(c.files).not.toContain('e2e/src/__tests__/helpers/mocks.ts');
  });

  it('sanitizeReport keeps "Confirmed bugs: 0" and lowercase "đã xác nhận" prose', async () => {
    const t = '- **Confirmed bugs / anti-patterns: 0**\nM\u1ed7i bug c\u1ea7n: root cause \u0111\u00e3 x\u00e1c nh\u1eadn (k\u00e8m b\u1eb1ng ch\u1ee9ng).';
    const r = sanitizeReport(t, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toBe(t);
  });

  it('sanitizeReport does NOT remove a heading on a "did not read … ENOENT" note', async () => {
    const t = '## QA Review Report\nDid not read mocks.ts \u2014 failed ENOENT';
    const r = sanitizeReport(t, REPO);
    expect(r.text).toContain('QA Review Report');
    expect(r.text).not.toContain('SYSTEM-CHECK REMOVED');
  });
});

// ── Y6 ───────────────────────────────────────────────────────────────────────
describe('Y6 — findDrift catches fabricated code on real files', () => {
  it('flags a quoted symbol that exists NOWHERE in the cited file', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'y6-'));
    try {
      fs.writeFileSync(path.join(root, 'sample.test.ts'), [
        'export const a = 1;', 'export const b = 2;', '// a comment', '// another comment',
      ].join('\n'));
      const report = '**1. `sample.test.ts:3-4` \u2014 runs `toHaveProperty(\'browsers\')` here.**';
      const v = verifyFinding(report, root);
      expect(v.verified).toBe(false);
      expect(v.checks.find((c) => c.kind === 'line')?.reason).toMatch(/comments\/blank|does not exist anywhere/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

// ── Y7 ───────────────────────────────────────────────────────────────────────
describe('Y7 — finalStepText holds only the text after the LAST tool call', () => {
  it('resets on tool_execution_start and accumulates the final answer', async () => {
    const collector: any = { chunks: [], toolCalls: [], text: '' };
    const textDelta = (delta: string) => ({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta } });
    mapAgentEvent(textDelta('Let me recall them.'), collector);
    mapAgentEvent({ type: 'tool_execution_start', toolCallId: 't1', toolName: 'worker_findings_recall', args: {} } as never, collector);
    mapAgentEvent(textDelta('The final synthesized report.'), collector);
    expect(collector.text).toBe('Let me recall them.The final synthesized report.');
    expect(collector.finalStepText).toBe('The final synthesized report.');
  });
});
