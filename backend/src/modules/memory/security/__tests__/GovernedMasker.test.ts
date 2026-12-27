/**
 * SA4E-460 B-19 — the GovernedMasker gate (TDD §7.2).
 *
 * The gate is a THIN adapter over the shipped primitives: the detector
 * patterns and the masking semantics are NOT changed — only the ORDER and the
 * fail-closed behaviour are new.
 */
import { describe, it, expect } from 'vitest';
import { PiiDetector } from '../../masking/detectors/PiiDetector.js';
import { CredentialDetector } from '../../masking/detectors/CredentialDetector.js';
import { ContentMasker } from '../../masking/maskers/ContentMasker.js';
import {
  createGovernedMasker, GovernedMasker, maskForEmbedding,
} from '../GovernedMasker.js';

const API_KEY = 'sk-abcdefghijklmnopqrstuvwxyz012345';

describe('SA4E-460 B-19 — GovernedMasker', () => {
  it('UT-MASK-01: the gate uses the SHIPPED primitive instances', () => {
    const masker = createGovernedMasker() as unknown as Record<string, unknown>;
    expect(masker.piiDetector).toBeInstanceOf(PiiDetector);
    expect(masker.credentialDetector).toBeInstanceOf(CredentialDetector);
    expect(masker.masker).toBeInstanceOf(ContentMasker);
  });

  it('UT-MASK-02: a credential is masked — the raw secret is absent', async () => {
    const result = await createGovernedMasker().maskForStorage(`the key is ${API_KEY}`);
    expect(result.maskedText).not.toContain(API_KEY);
    expect(result.maskedPatternTypes).toContain('api_key');
    expect(result.findingCount).toBeGreaterThan(0);
    expect(result.sensitivity).toBe('RESTRICTED');
  });

  it('UT-MASK-03: an email is masked with the canonical shipped format', async () => {
    const result = await createGovernedMasker().maskForStorage('write to alice@example.com now');
    expect(result.maskedText).toContain('a***@e***.com');
    expect(result.maskedText).not.toContain('alice@example.com');
    expect(result.maskedPatternTypes).toContain('email');
  });

  it('UT-MASK-04: a detector failure FAILS CLOSED — the exception propagates', async () => {
    const broken = {
      detect: () => { throw new Error('detector down'); },
    } as unknown as PiiDetector;
    const masker = new GovernedMasker(broken, new CredentialDetector(), new ContentMasker());
    await expect(masker.maskForStorage('a body')).rejects.toThrow('detector down');
  });

  it('UT-MASK-05: a benign body is unchanged and reports no finding', async () => {
    const body = 'a plain sentence about orders';
    const result = await createGovernedMasker().maskForStorage(body);
    expect(result.maskedText).toBe(body);
    expect(result.findingCount).toBe(0);
    expect(result.sensitivity).toBe('PUBLIC');
  });

  it('UT-MASK-06: the shared entry point masks the embed payload', async () => {
    const masked = await maskForEmbedding(`token=${API_KEY}`);
    expect(masked).not.toContain(API_KEY);
    expect(masked).toContain('[REDACTED]');
  });
});
