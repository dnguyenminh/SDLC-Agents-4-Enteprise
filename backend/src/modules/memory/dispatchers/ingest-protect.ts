/**
 * SA4E-463 AC4.1 / AC4.3 — the protection of ingested text BEFORE it is stored:
 * secrets/PII are masked (fail closed: a masker failure rejects the ingest, the
 * raw text is never stored) and prompt-injection spans are marked as untrusted
 * data (the entry is kept and tagged, never deleted).
 */
import { getGovernedMasker } from '../security/GovernedMasker.js';
import { scanForInjection } from '../security/IngressScanner.js';

/** The tag that marks an entry whose text carried injection patterns. */
export const INJECTION_FLAG_TAG = 'injection-flagged';

/** The protected form of one ingest text. */
export interface ProtectedIngestText {
  content: string;
  summary: string;
  tags: string;
  injectionPatterns: readonly string[];
}

/**
 * @param content - raw content
 * @param summary - raw summary
 * @param tags - comma-separated tags
 * @throws the masker error when the masking gate fails (nothing is stored)
 */
export async function protectIngestText(
  content: string, summary: string, tags: string,
): Promise<ProtectedIngestText> {
  const masker = getGovernedMasker();
  const maskedContent = (await masker.maskForStorage(content)).maskedText;
  const maskedSummary = (await masker.maskForStorage(summary)).maskedText;
  const scan = scanForInjection(maskedContent);
  const summaryScan = scanForInjection(maskedSummary);
  const patterns = [...new Set([...scan.patterns, ...summaryScan.patterns])];
  const flagged = scan.flagged || summaryScan.flagged;
  return {
    content: scan.sanitized,
    summary: summaryScan.sanitized,
    tags: flagged ? appendTag(tags, INJECTION_FLAG_TAG) : tags,
    injectionPatterns: patterns,
  };
}

/** Append one tag to a comma-separated list (no duplicate). */
function appendTag(tags: string, tag: string): string {
  const list = tags ? tags.split(',').map((t) => t.trim()).filter(Boolean) : [];
  return [...new Set([...list, tag])].join(',');
}
