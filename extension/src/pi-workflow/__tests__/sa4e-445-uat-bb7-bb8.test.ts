/**
 * SA4E-445 — PHẦN 8, `BB7..BB8` — the UAT follow-up suite of session `75098fd8`.
 *
 * LIVE EVIDENCE (session `75098fd8-9ec2-4322-b12d-04248edf3688`):
 *   BB7 the glued repetition collapse (`NearlyNearly…`) survives the
 *      sanitizer — the worker shipped it as its "report";
 *   BB8 the UI bubbles carry 80–280 consecutive newlines (a huge blank gap
 *      between the tokens of one bubble).
 */
import { describe, it, expect } from 'vitest';
import {
  sanitizeThinkingFallback, UNSTRUCTURED_THINKING_HEADER,
} from '../peer/worker-thinking-fallback.js';
import { StreamHandler } from '../../mcp/stream-handler.js';

describe('SA4E-445 BB7 — the glued repetition collapse is cut', () => {
  it('cuts the tail from the first glued collapse (NearlyNearly… / ActuallyActually…)', () => {
    const out = sanitizeThinkingFallback('Valid note. NearlyNearlyNearlyNearlyNearlyActuallyActually');
    expect(out.startsWith(UNSTRUCTURED_THINKING_HEADER)).toBe(true);
    expect(out).toContain('Valid note.');
    expect(out).not.toContain('NearlyNearly');
    expect(out).not.toContain('ActuallyActually');
  });
});

describe('SA4E-445 BB8 — the UI bubbles never carry a wall of newlines', () => {
  it('emits at most 2 consecutive newlines across 100 chunks', () => {
    const emitted: Array<{ eventType?: string; content?: string }> = [];
    const handler = new StreamHandler((m) => { emitted.push(m as never); });
    handler.emitToken('pi', 'Let me recall.', 'stream-bb8');
    for (let i = 0; i < 100; i++) handler.emitToken('pi', '\n', 'stream-bb8');
    handler.emitComplete('pi', 0, 'stream-bb8');
    const text = emitted.filter((m) => m.eventType === 'token').map((m) => m.content ?? '').join('');
    expect(text).toContain('Let me recall.');
    expect(/\n{3,}/.test(text)).toBe(false);
    expect((text.match(/\n/g) ?? []).length).toBeLessThanOrEqual(2);
  });
});
