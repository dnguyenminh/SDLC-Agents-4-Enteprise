/**
 * ContextHardening — SA4E-463 (AC4.1, AC4.3). Every retrieved segment is
 * masked (secrets/PII never reach the prompt or the caller raw) and scanned
 * for prompt-injection spans, which are marked untrusted — never deleted.
 */
import { getGovernedMasker } from '../security/GovernedMasker.js';
import { scanForInjection } from '../security/IngressScanner.js';
import type { RetrievedContextSegment } from './types.js';

/**
 * @param segments - the assembled segments
 * @returns new segments (masked, injection spans marked, `injection_flagged` set)
 * @throws the masker error — raw context is never passed on (fail closed)
 */
export async function hardenSegments(
  segments: readonly RetrievedContextSegment[],
): Promise<RetrievedContextSegment[]> {
  const masker = getGovernedMasker();
  const hardened: RetrievedContextSegment[] = [];
  for (const segment of segments) {
    const masked = (await masker.maskForStorage(segment.content)).maskedText;
    const scan = scanForInjection(masked);
    hardened.push({ ...segment, content: scan.sanitized, injection_flagged: scan.flagged || undefined });
  }
  return hardened;
}
