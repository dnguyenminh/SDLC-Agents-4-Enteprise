// SA4E-445 — the RUN SCOPE of the Real-LLM E2E gate.
//
// WHY this file exists: `.pi/sessions/` holds the transcripts of EVERY past
// run. The gate must only judge the transcripts of THE run it is given.
//
// The scoping has THREE levels:
//   1. the WORKERS — the exact needle `from coordinator tab: <coordTabId>`;
//   2. the COORDINATOR — resolved by the SHARED resolver
//      (`scripts/scorecard/coordinator.mjs`) so the gate and the scorecard
//      measure the SAME transcript (the marker alone also matches the
//      transcripts of the old runs);
//   3. the PEERS — the other tabs of the SAME coordinator prompt inside the
//      same window (a coordinator tab that overflowed before the plan was
//      written has no marker and would otherwise be invisible).
import fs from 'node:fs';
import path from 'node:path';
import { firstUserText, isWorkerOf, overlapsWindow, pickCoordinator } from '../scorecard/coordinator.mjs';
import { readJson } from './live-e2e-config.mjs';

/** The grace around the run window (a transcript may start a little earlier). */
const GRACE_MS = 120000;

/** The run manifest (the `entry.json`) of ONE live E2E run (null when unknown). */
export function loadRunManifest(repoRoot, coordTabId, tag) {
  const dir = path.join(repoRoot, 'documents', 'SA4E-445', 'scorecards');
  const files = [];
  if (tag) files.push(path.join(dir, `e2e-${tag}.entry.json`));
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) if (f.endsWith('.entry.json')) files.push(path.join(dir, f));
  }
  for (const file of files) {
    const data = readJson(file);
    if (data?.coordTabId === coordTabId) return data;
  }
  return null;
}

/** The prompt of a coordinator transcript (the part BEFORE the plan marker). */
export function promptPrefixOf(text) {
  const i = String(text ?? '').indexOf('\n\n[AUTO-DELEGATION]');
  return (i >= 0 ? String(text).slice(0, i) : String(text ?? '')).trim();
}

/** The run window of ONE manifest (ms; null when the manifest is unknown). */
export function windowOf(manifest) {
  const start = Date.parse(manifest?.startedAt ?? '');
  const end = Date.parse(manifest?.finishedAt ?? '');
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return { start, end };
}

/** Does this transcript overlap the run window (± the grace)? */
export function inWindow(transcript, win) {
  return overlapsWindow(transcript, win, GRACE_MS);
}

/** The peers of the run (the other tabs of the same prompt inside the window). */
function peersOf(transcripts, coord, win, coordTabId) {
  if (!coord || !win) return [];
  const prefix = promptPrefixOf(firstUserText(coord));
  if (!prefix) return [];
  return transcripts.filter((t) => {
    if (t === coord || isWorkerOf(t, coordTabId)) return false;
    return inWindow(t, win) && firstUserText(t).trim().startsWith(prefix);
  });
}

/** The coordinator + the workers + the peers of ONE run. */
export function scopeRun(transcripts, coordTabId, manifest) {
  const win = windowOf(manifest);
  const pick = pickCoordinator(transcripts, coordTabId, { window: win });
  const coord = pick.transcript;
  const workers = transcripts.filter((t) => isWorkerOf(t, coordTabId));
  const peers = peersOf(transcripts, coord, win, coordTabId);
  const all = coord ? [coord, ...workers, ...peers] : [...workers, ...peers];
  return { coord, workers, peers, all, window: win, matchedBy: pick.matchedBy };
}
