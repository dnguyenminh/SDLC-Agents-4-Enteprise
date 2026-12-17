/**
 * drain-guard.mjs — the stale-text guard of the drain (SA4E-467 TDD §11.5.1a).
 *
 * D30 (v3.2) — the false-green path: the 244 `VECTOR_EMBEDDING` tasks carry
 * a `payload.text` that is the text at the time the task was created. On the
 * measured corpus 242 / 244 payloads still match the entry's CURRENT text and
 * 2 do NOT (entries 653486 / 653498) ⇒ embedding the payload would write a
 * vector of a text the entry no longer has, while the writer labels the row
 * `live_onnx` / `measured` ⇒ a FALSE GREEN.
 *
 * The normative rule (ST-1 … ST-4):
 *   - the CURRENT side is built with the CANONICAL recipe A
 *     (`buildEmbeddingText` — RA-1) — never a third formulation;
 *   - the hashes are compared byte-exactly (two sha256 hex digests);
 *   - equal ⇒ embed `payload.text` (ST-2);
 *   - different ⇒ embed `currentText` (ST-3) and report the divergence;
 *   - the entry no longer exists ⇒ dead-letter `entry_not_found` (ST-4a);
 *   - the current text carries no content ⇒ dead-letter `invalid_payload`
 *     (ST-4b) — the test is `trim()`, NOT `length === 0` (the canonical
 *     recipe of a NULL/empty pair yields the single separator space `" "`).
 *
 * PURE — no I/O. The module is unit-tested directly.
 */
import { buildEmbeddingText, contentHash } from '../../../../src/modules/memory/vector/provenance.ts';

/** The dead-letter class of a vanished entry (the 468 taxonomy — no new class). */
export const ENTRY_NOT_FOUND_CLASS = 'entry_not_found';

/** The dead-letter class of an empty current text (the 468 taxonomy). */
export const INVALID_PAYLOAD_CLASS = 'invalid_payload';

/** The length of the published hash prefixes (8 hex chars). */
export const HASH_PREFIX_LENGTH = 8;

/**
 * Evaluate the guard for ONE candidate.
 *
 * `task` carries the JOINed entry (`entry_exists`, `entry_summary`,
 * `entry_content`). The result is either a dead-letter decision or the text
 * that MUST be embedded.
 *
 * The three cases of `entry_exists`:
 *   - `false`  ⇒ the entry no longer exists ⇒ dead-letter `entry_not_found`
 *     (ST-4a) — this is the ONLY proof of a vanished entry;
 *   - `true`   ⇒ the entry exists ⇒ the full comparison (ST-1 … ST-3);
 *   - `undefined` ⇒ the candidate does NOT carry the join data (a caller that
 *     did not use `selectCandidates`) ⇒ the guard CANNOT be evaluated ⇒ the
 *     payload text is embedded and the caller publishes the counter
 *     `guardNotEvaluated` + a WARN. The drain's candidate query ALWAYS
 *     selects the join ⇒ the guard is evaluated for EVERY claimed candidate.
 */
export function evaluateStaleText(task, payloadText) {
  if (task?.entry_exists === false) {
    return {
      evaluated: true,
      deadLetterClass: ENTRY_NOT_FOUND_CLASS,
      reason: `${ENTRY_NOT_FOUND_CLASS}: the knowledge_entries row for entry_id ${task?.entry_id} no longer exists`,
      stale: false,
    };
  }
  if (task?.entry_exists !== true) {
    return {
      evaluated: false,
      deadLetterClass: null,
      reason: null,
      stale: false,
      payloadText,
      currentText: null,
      payloadHash: contentHash(payloadText),
      currentHash: null,
      textToEmbed: payloadText,
      detail: null,
    };
  }
  const currentText = buildEmbeddingText(task.entry_summary, task.entry_content);
  if (currentText.trim() === '') {
    return {
      evaluated: true,
      deadLetterClass: INVALID_PAYLOAD_CLASS,
      reason: `${INVALID_PAYLOAD_CLASS}: the current text of entry_id ${task.entry_id} carries no content`,
      stale: false,
    };
  }
  const payloadHash = contentHash(payloadText);
  const currentHash = contentHash(currentText);
  const stale = payloadHash !== currentHash;
  return {
    evaluated: true,
    deadLetterClass: null,
    reason: null,
    stale,
    payloadText,
    currentText,
    payloadHash,
    currentHash,
    // ST-2 / ST-3 — the text that is ACTUALLY embedded.
    textToEmbed: stale ? currentText : payloadText,
    detail: stale ? staleRowDetail(task, payloadText, currentText, payloadHash, currentHash) : null,
  };
}

/** The published detail of one stale-text row (the report contract of §11.5). */
export function staleRowDetail(task, payloadText, currentText, payloadHash, currentHash) {
  return {
    taskId: task.id,
    entry_id: task.entry_id,
    payloadLen: payloadText.length,
    currentLen: currentText.length,
    payloadHashPrefix: payloadHash.slice(0, HASH_PREFIX_LENGTH),
    currentHashPrefix: currentHash.slice(0, HASH_PREFIX_LENGTH),
  };
}
