// SA4E-445 — the CHECKS of the Real-LLM E2E gate.
//
// Every check reads the REAL artifacts of the run (the `.jsonl` transcripts +
// the session evidence under `.pi/sessions/<coordTabId>/`). Nothing here
// trusts a flag: a check that cannot see its evidence FAILS.
import fs from 'node:fs';
import path from 'node:path';
import { textOf } from '../scorecard/transcript.mjs';
import { ENV_DEATH_PATTERNS, isOverflow } from './live-e2e-error-patterns.mjs';
import { envDeathsFromArtifacts, failedIngestRows, recallFailuresIgnoringLocal } from './live-e2e-recall-check.mjs';
import { scopeRun } from './live-e2e-run-scope.mjs';

export { envDeathsFromArtifacts, failedIngestRows, recallFailuresIgnoringLocal };

/** ONE message record of a transcript (the usage + errorMessage are kept). */
function messageOf(rec) {
  return {
    role: rec.message?.role, stopReason: rec.message?.stopReason,
    content: rec.message?.content, timestamp: rec.timestamp,
    usage: rec.message?.usage, errorMessage: rec.message?.errorMessage,
  };
}

/** Parse ONE `.jsonl` transcript (the FULL message — usage + errorMessage kept). */
export function parseTranscript(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const msgs = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    if (rec?.type !== 'message') continue;
    msgs.push(messageOf(rec));
  }
  const assistants = msgs.filter((m) => m.role === 'assistant');
  const last = assistants[assistants.length - 1];
  return { file, msgs, assistants, last, raw, lastText: last ? textOf(last) : '' };
}

/** Every transcript of the workspace (the `.jsonl` files). */
export function loadTranscripts(repoRoot) {
  const dir = path.join(repoRoot, '.pi', 'sessions');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'))
    .sort()
    .map((f) => parseTranscript(path.join(dir, f)));
}

/** The session evidence of ONE coordinator session. */
export function loadSessionDir(repoRoot, coordTabId) {
  return path.join(repoRoot, '.pi', 'sessions', coordTabId);
}

/**
 * The worker-findings index rows of ONE session.
 *
 * FAIL-LOUD: a missing / broken index used to return `[]` — and every check
 * that reads it (duplicate kbIds, recall failures) then reported "0" ⇒ a run
 * WITHOUT ANY FINDING looked green. Now the gate stops with the reason.
 */
export function loadIndexRows(repoRoot, coordTabId) {
  const file = path.join(loadSessionDir(repoRoot, coordTabId), 'worker-findings-index.json');
  if (!fs.existsSync(file)) throw new Error(`worker-findings-index.json is MISSING (${file})`);
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) { throw new Error(`worker-findings-index.json is UNREADABLE (${file}): ${err.message}`); }
  if (!Array.isArray(data?.entries)) throw new Error(`worker-findings-index.json has NO 'entries' array (${file})`);
  return data.entries;
}

/** The total tokens spent in ONE transcript. */
export function tokensOf(transcript) {
  let total = 0;
  for (const m of transcript.msgs ?? []) {
    const usage = m?.usage;
    if (usage && typeof usage.totalTokens === 'number') total += usage.totalTokens;
  }
  return total;
}

/** The wall-clock span of ONE transcript (seconds). */
export function spanSecOf(transcript) {
  const stamps = (transcript.msgs ?? []).map((m) => Date.parse(m.timestamp ?? '')).filter((n) => Number.isFinite(n));
  if (stamps.length < 2) return 0;
  return Math.round((Math.max(...stamps) - Math.min(...stamps)) / 1000);
}

/** The error text of ONE assistant message (the SDK keeps it beside the content). */
export function errorOf(msg) {
  const raw = msg?.errorMessage ?? '';
  const content = textOf(msg);
  return `${raw} ${content}`;
}

/** Is this assistant message the cold-start context overflow? */
export function isColdStartOverflow(transcript) {
  const first = (transcript.assistants ?? [])[0];
  if (!first) return false;
  return isOverflow(errorOf(first));
}

/** The count of the transcripts whose FIRST assistant turn overflowed. */
export function countColdStartOverflows(transcripts) {
  return transcripts.filter((t) => isColdStartOverflow(t)).length;
}

/** The environment deaths of ONE transcript (the ASSISTANT messages, in order). */
function envDeathHits(transcript) {
  return (transcript.assistants ?? []).filter((m) => ENV_DEATH_PATTERNS.some((re) => re.test(errorOf(m))));
}

/**
 * Is this assistant message a RECOVERY of a previous environment death?
 *
 * A recovery needs REAL output: an `aborted` turn or an empty turn did not
 * answer the prompt — counting them as "recovered" hid the dead env.
 */
function isRecovery(msg) {
  if (msg.stopReason === 'error' || msg.stopReason === 'aborted') return false;
  if (ENV_DEATH_PATTERNS.some((re) => re.test(errorOf(msg)))) return false;
  return textOf(msg).trim().length > 0;
}

/**
 * The environment deaths that were NOT recovered.
 *
 * WHY the assistant index (NOT the message index): `assistants` is a FILTERED
 * subset of `msgs` — comparing an index of `msgs` with an index of
 * `assistants` is an off-by-N bug that silently mis-reports recovery.
 */
export function countUnrecoveredEnvDeaths(transcripts) {
  let unrecovered = 0;
  for (const t of transcripts) {
    const assistants = t.assistants ?? [];
    const hits = envDeathHits(t);
    for (let i = 0; i < assistants.length; i++) {
      if (!hits.includes(assistants[i])) continue;
      if (!assistants.slice(i + 1).some(isRecovery)) unrecovered++;
    }
  }
  return unrecovered;
}

/**
 * The duplicate kbIds of the worker-findings index.
 *
 * Only DIFFERENT findings count: the same row listed twice is not a defect,
 * but two workers sharing one kbId IS (the second ingest overwrote the first).
 */
export function duplicateKbIds(rows) {
  const groups = new Map();
  for (const row of rows ?? []) {
    const id = row?.kbId;
    if (id === null || id === undefined) continue;
    const key = `${row?.workerTabId ?? ''}|${row?.localPath ?? ''}|${row?.scope ?? ''}|${row?.round ?? ''}`;
    const g = groups.get(id) ?? { count: 0, keys: new Set() };
    g.count++;
    g.keys.add(key);
    groups.set(id, g);
  }
  return [...groups.entries()]
    .filter(([, g]) => g.count > 1 && g.keys.size > 1)
    .map(([id, g]) => ({ kbId: id, count: g.count, distinct: g.keys.size }));
}

/** The whole transcript text of the coordinator (the recall happens there). */
export function coordinatorText(transcript) {
  return (transcript?.msgs ?? []).map((m) => textOf(m)).join('\n');
}

/**
 * The coordinator + the workers + the peers of ONE run.
 *
 * The scope is the run manifest's WINDOW + the worker needle — never "every
 * transcript but the coordinator" (that would count the old runs).
 */
export function splitRun(transcripts, coordTabId, manifest) {
  const scope = scopeRun(transcripts, coordTabId, manifest);
  return { ...scope, coordPick: { transcript: scope.coord, matchedBy: scope.matchedBy } };
}
