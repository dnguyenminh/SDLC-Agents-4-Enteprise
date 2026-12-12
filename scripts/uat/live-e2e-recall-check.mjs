// SA4E-445 — the RECALL-FAILURE check of the Real-LLM E2E gate.
//
// WHY this file exists: the gate must detect the recall failures EXACTLY as
// production emits them. The first version matched only `RECALL ERROR` /
// `NOT a missing finding` and read the id with `\[#(\d+)` — but production
// ALSO emits `#<kbId>: recall failed (<reason>)` (a rejected per-entry recall)
// and `kbId=<id>` (the body-level gap). Those two forms were invisible ⇒ a
// run where EVERY recall failed still reported "0 recall failures".
//
// FAIL-LOUD: a recall failure whose kbId cannot be resolved to an index row
// is a VIOLATION — a check that cannot see its evidence must not pass.
import fs from 'node:fs';
import { isEnvDeath, isRecallFailure } from './live-e2e-error-patterns.mjs';

/** The id patterns of the production recall messages (first match wins). */
const ID_PATTERNS = [
  /\[#(\d+)[^\]]*\]/,       // [#653486 tab:… scope r1] RECALL ERROR: …
  /#(\d+): recall failed/i, // #653486: recall failed (…)
  /kbId=(\d+)/i,           // the body-level gap of the KB transport
];

/** The kbId of ONE recall-failure line (null when the line carries none). */
export function recallIdOf(line) {
  for (const re of ID_PATTERNS) {
    const m = re.exec(line);
    if (m) return Number(m[1]);
  }
  return null;
}

/** The reason of ONE recall-failure line (the parenthesised tail or the gap). */
export function recallReasonOf(line) {
  const paren = /\(([^)]*)\)\s*$/.exec(line);
  if (paren) return paren[1].trim();
  const after = /RECALL ERROR:\s*(.+)$/i.exec(line);
  return after ? after[1].trim() : line.trim();
}

/** EVERY recall-failure hit of ONE text (the id + the reason + the line). */
export function recallFailureHits(text) {
  const hits = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!isRecallFailure(line)) continue;
    hits.push({ kbId: recallIdOf(line), reason: recallReasonOf(line), line: line.trim().slice(0, 200) });
  }
  return hits;
}

/**
 * The recall failures that IGNORED an existing local copy.
 *
 * The fix (Bug 2) falls back to `e.localPath` when `mem_get` throws — so a
 * recall failure while the local copy EXISTS on disk is a REAL defect. A
 * failure whose kbId cannot be resolved is a violation too (fail-loud).
 */
export function recallFailuresIgnoringLocal(rows, coordinatorText) {
  const byId = new Map();
  for (const row of rows ?? []) if (row?.kbId !== null && row?.kbId !== undefined) byId.set(row.kbId, row);
  const violations = [];
  for (const hit of recallFailureHits(coordinatorText)) {
    const row = hit.kbId === null ? undefined : byId.get(hit.kbId);
    const localPath = row?.localPath;
    const exists = typeof localPath === 'string' && localPath.length > 0 && fs.existsSync(localPath);
    if (exists) violations.push({ ...hit, localPath, kind: 'ignored-local-copy' });
    else if (hit.kbId === null || !row) violations.push({ ...hit, localPath: null, kind: 'unresolved' });
  }
  return violations;
}

/**
 * The environment deaths visible in the ARTIFACTS (not in an assistant message).
 *
 * WHY: the MCP/KB can die while every assistant message stays healthy — the
 * failure then only shows up in the index rows (`error`) and in the recall
 * gaps. Without this the gate would answer "CODE FAIL" for an env outage.
 */
export function envDeathsFromArtifacts(rows, text) {
  const deaths = [];
  for (const row of rows ?? []) {
    const err = row?.error;
    if (err && isEnvDeath(err)) {
      deaths.push({ source: 'index-row', kbId: row.kbId ?? null, detail: String(err).slice(0, 160) });
    }
  }
  for (const hit of recallFailureHits(text)) {
    if (isEnvDeath(hit.reason)) {
      deaths.push({ source: 'recall-gap', kbId: hit.kbId, detail: hit.reason.slice(0, 160) });
    }
  }
  return deaths;
}

/** The index rows whose KB ingest FAILED (the finding never reached the KB). */
export function failedIngestRows(rows) {
  return (rows ?? []).filter((r) => r?.kbId === null || r?.kbId === undefined);
}
