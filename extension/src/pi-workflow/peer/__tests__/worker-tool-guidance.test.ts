/** A5: worker guidance states that code_search finds declared symbols only. */
import { describe, it, expect } from 'vitest';
import { WORKER_TOOL_GUIDANCE } from '../worker-tool-guidance.js';

describe('WORKER_TOOL_GUIDANCE', () => {
  it('tells workers to use grep for usages/text, not code_search', () => {
    expect(WORKER_TOOL_GUIDANCE).toContain('code_search finds declared symbols only');
    expect(WORKER_TOOL_GUIDANCE).toContain('grep');
  });
});
