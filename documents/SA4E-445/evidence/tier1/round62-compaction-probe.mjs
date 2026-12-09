// SA4E-445 — Vòng 6.2 (bổ sung #2) — the READERS of the compaction measurement.
// Mỗi reader đọc MỘT nguồn sự thật của run live E2E (READ-ONLY): `evidence-store.json`
// (marker trip headroom) · `stopReason` (lượt bị cắt — PROXY) · event `context-compaction`
// (start / end / cặp) · marker `Compaction·` (digest ĐÃ tới model) · `compaction-metrics.json`
// (bộ đếm do CODE ĐANG CHẠY tạo ra — AUTHORITATIVE).
//
// NGỮ NGHĨA ĐO (SM follow-up #2 — bỏ "báo động giả"):
//   - `trips` = `metrics.trips` KHI CÓ artifact ⇒ `tripsSource='artifact'`; KHÔNG có
//     artifact ⇒ proxy `max(evidence, stops)` ⇒ `tripsSource='proxy'` (có thể thổi phồng:
//     một turn bị cắt KHÔNG có thinking bị predicate HM1 loại ⇒ KHÔNG phải trip).
//   - một record `Batch Tool Activity Digest` là record ĐI KÈM của trip, KHÔNG phải trip
//     mới ⇒ chỉ record `Batch Checkpoint` + lý do headroom mới tính là 1 trip.
import fs from 'node:fs';
import path from 'node:path';
import { loadIndexRows } from '../../../../scripts/uat/live-e2e-gate-checks.mjs';
import { mapEntriesToTranscripts } from '../../../../scripts/scorecard/session.mjs';
import { textOf } from '../../../../scripts/scorecard/transcript.mjs';

/** The stop reasons that mean "the turn was cut" (a PROXY signal, not a trip). */
export const CUT_STOPS = new Set(['aborted', 'length', 'batch-budget-reached']);
/** The title of the checkpoint record (the ONLY family that can be a trip). */
export const TRIP_TITLE = 'Batch Checkpoint';
/** The markers of a HEADROOM trip (the tool-budget brake is NOT a headroom trip). */
export const HEADROOM_MARKERS = ['Token Headroom', 'TOKEN_HEADROOM_REACHED'];
/** The header of a compaction block (the marker of an injected digest). */
export const DIGEST_MARK = 'Compaction·';

export function readJson(file) {
  if (!fs.existsSync(file)) throw new Error(`FAIL-LOUD: file MISSING: ${file}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function readJsonOrNull(file) {
  try {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  } catch {
    return null;
  }
}

/** Is this evidence record ONE headroom trip? */
function isTripRecord(r) {
  const title = String(r?.title ?? '');
  const desc = String(r?.description ?? '');
  if (!title.includes(TRIP_TITLE)) return false;
  return HEADROOM_MARKERS.some((m) => title.includes(m) || desc.includes(m));
}

/** The headroom trips of ONE worker (from its evidence store). */
export function tripsFromEvidence(root, tabId) {
  const file = path.join(root, '.pi', 'sessions', tabId, 'evidence-store.json');
  const data = readJsonOrNull(file);
  const records = Array.isArray(data?.records) ? data.records : [];
  return records.filter(isTripRecord).length;
}

/** The cut turns of ONE transcript (the second source of the trips — a PROXY). */
export function tripsFromStops(transcript) {
  if (!transcript) return 0;
  return (transcript.assistants ?? []).filter((a) => CUT_STOPS.has(a.stopReason)).length;
}

/** The FIRST object of a record that names a `context-compaction` event. */
function findEvent(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.name === 'context-compaction' && typeof node.phase === 'string' && node.id) return node;
  for (const value of Object.values(node)) {
    const hit = findEvent(value);
    if (hit) return hit;
  }
  return null;
}

/** The `context-compaction` events of ONE transcript (the starts, the ends, the pairs). */
export function compactionEvents(file) {
  const open = new Set();
  let starts = 0;
  let ends = 0;
  let pairs = 0;
  if (!file) return { pairs, starts, ends };
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.includes('context-compaction')) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    const ev = findEvent(rec);
    if (!ev) continue;
    if (ev.phase === 'start') { starts += 1; open.add(ev.id); }
    else if (ev.phase === 'end') { ends += 1; if (open.delete(ev.id)) pairs += 1; }
  }
  return { pairs, starts, ends };
}
/** The prompts that carry a compaction digest (the marker `Compaction·`). */
export function digestInjections(transcript) {
  if (!transcript) return 0;
  return (transcript.msgs ?? []).filter((m) => m.role === 'user' && textOf(m).includes(DIGEST_MARK)).length;
}

/**
 * A counter of the artifact: the REAL value, or `null` when the field is ABSENT.
 *
 * SA4E-445 Vòng 6.2.1: `null` (vắng mặt) ≠ `0` (bằng 0). 0 là một con số CÓ
 * NGHĨA ("không có digest nào do LLM viết"); vắng mặt là "chưa biết" (run của
 * code TRƯỚC 6.2.1 chưa ghi counter) ⇒ ghi 0 là nói dối.
 */
function counterOf(data, key) {
  const raw = data?.[key];
  return raw === undefined || raw === null ? null : Number(raw);
}

/** The metrics artifact of ONE worker (null when it does NOT exist). */
export function metricsOf(root, tabId) {
  const file = path.join(root, '.pi', 'sessions', tabId, 'compaction-metrics.json');
  const data = readJsonOrNull(file);
  if (!data) return null;
  return {
    trips: Number(data.trips ?? 0),
    compactionFoldPasses: Number(data.compactionFoldPasses ?? 0),
    compactionLlmCalls: Number(data.compactionLlmCalls ?? 0),
    totalCompactionMs: Number(data.totalCompactionMs ?? 0),
    // SA4E-445 Vòng 6.2 (TA fix F9): the trips whose fold was REJECTED (the
    // ratio guard ⇒ the heuristic carried the trip). It is a COUNTER (0/1 per
    // trip) that adds up over the session — it is NEVER a FAIL-LOUD.
    compactionFoldFailed: Number(data.compactionFoldFailed ?? 0),
    // SA4E-445 Vòng 6.2.1 (HM4): the SOURCE of the digest (the LLM digest vs
    // the heuristic fallback). `null` = the field is ABSENT in the artifact.
    digestLlmSucceeded: counterOf(data, 'digestLlmSucceeded'),
    digestFallbackCount: counterOf(data, 'digestFallbackCount'),
  };
}

/** The artifact status of ONE worker (OK / N/A (0 trip) / MISSING (có trip!)). */
export function artifactStatusOf(trips, metricsPresent) {
  if (metricsPresent) return 'OK';
  return trips > 0 ? 'MISSING (có trip!)' : 'N/A (0 trip)';
}
/** The 1:1 verdict of ONE worker (the trips vs ONE published count). */
export function verdictOf(trips, count) {
  if (trips === 0 && count === 0) return 'n/a';
  if (count === trips) return '1:1 OK';
  return count < trips ? 'MISSING' : 'EXTRA';
}
/** The honest caveats of ONE worker row (the notes SM reads). */
function notesOf(row) {
  const notes = [];
  if (row.tripsSource === 'proxy') {
    notes.push('trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking');
  }
  if (row.eventsStarted !== row.eventsEnded) notes.push('CÓ event lẻ (start≠end)');
  if (row.events === 0 && row.digestInjected > 0) {
    notes.push('runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK');
  }
  return notes;
}

/** ONE worker row (the trips + the events + the blocks + the metrics). */
export function workerRow(root, tabId, transcript) {
  const evidence = tripsFromEvidence(root, tabId);
  const stops = tripsFromStops(transcript);
  const metrics = metricsOf(root, tabId);
  const tripsSource = metrics ? 'artifact' : 'proxy';
  const trips = metrics ? metrics.trips : Math.max(evidence, stops);
  const ev = compactionEvents(transcript?.file);
  const digestInjected = digestInjections(transcript);
  const row = {
    tabId, tab8: tabId.slice(0, 8),
    transcriptFile: transcript ? path.basename(transcript.file) : null,
    tripsFromEvidence: evidence, tripsFromStops: stops, trips, tripsSource,
    events: ev.pairs, eventsStarted: ev.starts, eventsEnded: ev.ends,
    digestInjected, metrics, metricsPresent: metrics !== null,
    artifactStatus: artifactStatusOf(trips, metrics !== null),
    verdict: verdictOf(trips, ev.pairs),
    verdictBlocks: verdictOf(trips, digestInjected),
  };
  row.notes = notesOf(row);
  return row;
}

/** The worker tab id → its transcript (the index rows + the timestamp match). */
export function pairWorkers(root, manifest, pool) {
  let entries = [];
  try { entries = loadIndexRows(root, manifest.coordTabId); } catch { entries = []; }
  if (!entries.length) return new Map();
  return mapEntriesToTranscripts(entries, pool);
}
