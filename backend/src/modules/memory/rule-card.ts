/**
 * SA4E-445 v2.11 — Rule Card standard + ingest validation.
 *
 * ADR / Rule Cards ingested into the KB MUST carry module + severity
 * metadata (encoded in the comma-separated `tags` column as `module:<path>`
 * and `severity:<level>`). This module validates the metadata and returns a
 * human-readable warning when fields are missing. Validation is FAIL-OPEN:
 * the ingest itself is never blocked — a card without metadata is still
 * stored, just with a logged warning so the agent learns to add the fields.
 */
import pino from 'pino';

const logger = pino({ name: 'rule-card' });

/** Card types that require module + severity metadata (per the standard). */
export const CARD_TYPE_PREFIX = 'card:';

/**
 * Validate rule-card metadata on ingest.
 * @param type  - The KB type being ingested (e.g. 'DECISION', 'PROCEDURE', 'CONTEXT')
 * @param tags  - The comma-separated tags string (may be empty)
 * @returns A warning message when required metadata is missing, else null.
 */
export function validateRuleCard(type: string, tags: string): string | null {
  const tagList = splitTags(tags);
  const hasModule = tagList.some((t) => t.toLowerCase().startsWith('module:'));
  const hasSeverity = tagList.some((t) => t.toLowerCase().startsWith('severity:'));
  const isCard = tagList.some((t) => t.toLowerCase().startsWith(CARD_TYPE_PREFIX));

  // Only DECISION-type entries and explicit `card:*` tags need the metadata.
  const requiresMeta = type === 'DECISION' || isCard;
  if (!requiresMeta) return null;

  const missing: string[] = [];
  if (!hasModule) missing.push('module:<path>');
  if (!hasSeverity) missing.push('severity:<level>');
  if (missing.length === 0) return null;

  const msg = `[RuleCard] type=${type} is missing ${missing.join(', ')} — add metadata for module-scoped retrieval`;
  logger.warn({ type, tags }, msg);
  return msg;
}

/** Split a comma-separated tags string into trimmed, non-empty values. */
function splitTags(tags: string): string[] {
  return (tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}
