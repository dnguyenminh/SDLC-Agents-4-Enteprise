/**
 * SA4E-445 Contract C — scorecard MIRROR sync check.
 *
 * `scripts/scorecard/replay-mirror.mjs` chạy 100% offline (không import TS
 * được) nên các danh sách registry/guard của nó là MIRROR của mã nguồn TS.
 * Suite này sync-check từng mục: đổi registry TS mà không đổi mirror ⇒ đỏ.
 * Split from session-replay-invariants.test.ts (the 200-line file gate).
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { TOOL_ACCESS_REGISTRY } from '../session-host/tool-capability-registry.js';
import { NEXT_STEP_MARKER } from '../session-host/denial-message.js';

const MIRROR_PATH = path.resolve(__dirname, '../../../../scripts/scorecard/replay-mirror.mjs');

describe('Contract C — scorecard mirror sync (scripts/scorecard/replay-mirror.mjs)', () => {
  const mirrorSrc = fs.readFileSync(MIRROR_PATH, 'utf8');
  const mirrorArray = (name: string): string[] => {
    const m = new RegExp(`export const ${name}[^=]*=\\s*\\[([^\\]]*)\\]`).exec(mirrorSrc);
    expect(m, `mirror array ${name} found`).not.toBeNull();
    return [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  };

  it('READ_ONLY_TOOLS mirror covers every TS-registered read-only tool', () => {
    const mirror = new Set(mirrorArray('READ_ONLY_TOOLS'));
    for (const [name, access] of Object.entries(TOOL_ACCESS_REGISTRY)) {
      if (access === 'read-only') expect(mirror, name).toContain(name);
    }
  });

  it('SANDBOX_GATED_TOOLS mirror covers every TS-registered sandbox-gated tool', () => {
    const mirror = new Set(mirrorArray('SANDBOX_GATED_TOOLS'));
    for (const [name, access] of Object.entries(TOOL_ACCESS_REGISTRY)) {
      if (access === 'sandbox-gated') expect(mirror, name).toContain(name);
    }
  });

  it('NEXT_STEP_MARKER + REPEAT_HARD_STOP mirrors match the TS sources', () => {
    expect(mirrorSrc).toContain(`export const NEXT_STEP_MARKER = '${NEXT_STEP_MARKER}'`);
    expect(mirrorSrc).toContain('export const REPEAT_HARD_STOP = 5');
  });
});
