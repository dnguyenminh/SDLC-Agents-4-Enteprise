/**
 * BUG-SA4E-463 (found while capturing UG evidence, SA4E-459 wave D): overlapping detections leaked the tail
 * of a secret. `api_key=sk-live-…0000000000000000` is matched by the `password` pattern AND, inside it, by the
 * phone/credit-card patterns on the digit run; the inner one was replaced first, then the outer replacement
 * used stale offsets and left the last characters of the key in the stored text ("[REDACTED]00").
 */
import { describe, it, expect } from 'vitest';
import { ContentMasker } from '../maskers/ContentMasker.js';
import { CredentialDetector } from '../detectors/CredentialDetector.js';
import { PiiDetector } from '../detectors/PiiDetector.js';
import type { DetectionResult } from '../models/MaskingTypes.js';

const SECRET = 'sk-live-51HfakeFAKEfake0000000000000000';
const TEXT = `Cấu hình demo: api_key=${SECRET} dùng cho môi trường thử.`;

function detectAll(text: string): DetectionResult[] {
  const cfg = {} as never;
  return [...new CredentialDetector().detect(text, cfg), ...new PiiDetector().detect(text, cfg)];
}

describe('ContentMasker — overlapping detections', () => {
  it('BUG-SA4E-463: the real detector set yields overlapping matches on this input', () => {
    const d = detectAll(TEXT).sort((a, b) => a.start - b.start);
    expect(d.length).toBeGreaterThan(1);
    expect(d.some((x, i) => i > 0 && x.start < d[i - 1].end)).toBe(true);
  });

  it('BUG-SA4E-463: no character of the secret survives masking', () => {
    const out = new ContentMasker().applyMasking(TEXT, detectAll(TEXT), 'USER', 'HIGH' as never, false);
    expect(out).toContain('[REDACTED]');
    expect(out).not.toMatch(/REDACTED\]0/);
    expect(out).not.toContain('0000');
    expect(out.endsWith(' dùng cho môi trường thử.')).toBe(true);
    expect(out.startsWith('Cấu hình demo: ')).toBe(true);
  });

  it('non-overlapping detections are all masked, text between them is kept', () => {
    const t = 'mail a@b.io và token=abcdef123 xong';
    const out = new ContentMasker().applyMasking(t, detectAll(t), 'USER', 'HIGH' as never, false);
    expect(out).not.toContain('a@b.io');
    expect(out).not.toContain('abcdef123');
    expect(out).toContain(' và ');
    expect(out.endsWith(' xong')).toBe(true);
  });
});
