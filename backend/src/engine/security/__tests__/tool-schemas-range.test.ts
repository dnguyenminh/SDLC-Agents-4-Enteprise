/** SA4E-417 B2 (TA-REVIEW-A) — read_code_block must reject an inverted line range. */
import { describe, it, expect } from 'vitest';
import { validateToolArgs } from '../tool-schemas.js';

const call = (start_line: number, end_line: number) =>
  validateToolArgs('read_code_block', { file_path: 'src/a.ts', start_line, end_line });

describe('SA4E-417 read_code_block line range', () => {
  it('rejects start_line > end_line', () => {
    const r = call(10, 5);
    expect(r.valid).toBe(false);
    expect(r.errors.join(' ')).toMatch(/start_line.*end_line/);
  });
  it('accepts equal and ascending ranges', () => {
    expect(call(5, 5).valid).toBe(true);
    expect(call(0, 50).valid).toBe(true);
  });
});
