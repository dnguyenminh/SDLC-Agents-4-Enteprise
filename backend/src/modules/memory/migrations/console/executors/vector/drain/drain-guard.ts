/**
 * SA4E-467 / SA4E-479 — the stale-text guard of the drain (TDD §11.5.1a, ST-1 … ST-4), moved from
 * scripts/kb-vector-store/lib/drain/drain-guard.mjs. PURE — no I/O.
 *   equal hashes => embed payload.text (ST-2); different => embed the CURRENT text (ST-3);
 *   vanished entry => dead-letter entry_not_found (ST-4a); empty text => invalid_payload (ST-4b, trim()).
 */
import { buildEmbeddingText, contentHash } from '../../../../../vector/provenance.js';

/** The dead-letter class of a vanished entry (the 468 taxonomy). */
export const ENTRY_NOT_FOUND_CLASS = 'entry_not_found';
/** The dead-letter class of an empty current text (the 468 taxonomy). */
export const INVALID_PAYLOAD_CLASS = 'invalid_payload';
/** The length of the published hash prefixes (8 hex chars). */
export const HASH_PREFIX_LENGTH = 8;

/** A dead-letter verdict of the guard. */
function deadLetter(deadLetterClass: string, reason: string) {
  return { evaluated: true, deadLetterClass, reason, stale: false } as Record<string, any>;
}

/** The candidate carries no entry join: the guard cannot run, the payload is embedded. */
function notEvaluated(payloadText: string) {
  return {
    evaluated: false, deadLetterClass: null, reason: null, stale: false, payloadText, currentText: null,
    payloadHash: contentHash(payloadText), currentHash: null, textToEmbed: payloadText, detail: null,
  } as Record<string, any>;
}

/** Full comparison of payload and current text (ST-1 … ST-3). */
function compareTexts(task: any, payloadText: string, currentText: string) {
  const payloadHash = contentHash(payloadText);
  const currentHash = contentHash(currentText);
  const stale = payloadHash !== currentHash;
  return {
    evaluated: true, deadLetterClass: null, reason: null, stale, payloadText, currentText, payloadHash, currentHash,
    textToEmbed: stale ? currentText : payloadText,
    detail: stale ? staleRowDetail(task, payloadText, currentText, payloadHash, currentHash) : null,
  } as Record<string, any>;
}

/** Evaluate the guard for ONE candidate (`entry_exists` false / true / undefined). */
export function evaluateStaleText(task: any, payloadText: string): Record<string, any> {
  if (task?.entry_exists === false) {
    return deadLetter(ENTRY_NOT_FOUND_CLASS,
      `${ENTRY_NOT_FOUND_CLASS}: the knowledge_entries row for entry_id ${task?.entry_id} no longer exists`);
  }
  if (task?.entry_exists !== true) return notEvaluated(payloadText);
  const currentText = buildEmbeddingText(task.entry_summary, task.entry_content);
  if (currentText.trim() === '') {
    return deadLetter(INVALID_PAYLOAD_CLASS,
      `${INVALID_PAYLOAD_CLASS}: the current text of entry_id ${task.entry_id} carries no content`);
  }
  return compareTexts(task, payloadText, currentText);
}

/** The published detail of one stale-text row (the report contract of §11.5). */
export function staleRowDetail(task: any, payloadText: string, currentText: string, payloadHash: string, currentHash: string) {
  return {
    taskId: task.id, entry_id: task.entry_id, payloadLen: payloadText.length, currentLen: currentText.length,
    payloadHashPrefix: payloadHash.slice(0, HASH_PREFIX_LENGTH), currentHashPrefix: currentHash.slice(0, HASH_PREFIX_LENGTH),
  };
}
