// DEBUG — verify the coordinator resolution against the REAL transcripts.
import { buildTranscript } from '../../../../scripts/scorecard/transcript.mjs';
import { autoDelegationCandidates, firstAt, isWorkerOf, lastAssistantAt, pickCoordinator, startedAt } from '../../../../scripts/scorecard/coordinator.mjs';
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const dir = path.join(REPO, '.pi', 'sessions');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort();
const transcripts = files.map((f) => buildTranscript(path.join(dir, f)));

const RUNS = [
  { tab: '9b9af7b5-1b35-4ebb-a279-ad18fc6f017e', expect: '2026-12-05T13-26-44-631Z' },
  { tab: '072df63b-d102-48f2-9b61-309f5d42c902', expect: '2026-12-05T20-26-22-550Z' },
  { tab: '798d25b0-9b8d-445f-a938-c6c25c13cfe2', expect: '2026-12-05T20-41-23-813Z' },
  { tab: 'c6b68f6d-728c-4ac0-a199-63fb8477645b', expect: '2026-12-05T21-03-34-110Z' },
  { tab: '57e7ded8-0f10-4a78-9297-a205d1e69364', expect: '2026-12-05T21-59-03-608Z' },
];

let bad = 0;
for (const r of RUNS) {
  const pick = pickCoordinator(transcripts, r.tab);
  const got = path.basename(pick.transcript?.file ?? 'NONE');
  const ok = got.startsWith(r.expect);
  if (!ok) bad++;
  const workers = transcripts.filter((t) => isWorkerOf(t, r.tab));
  const firstWorker = workers.map(startedAt).filter((n) => n > 0).sort((a, b) => a - b)[0];
  console.log(`${ok ? 'OK  ' : 'BAD '} ${r.tab.slice(0, 8)} → ${got} (expect ${r.expect}) via=${pick.matchedBy}`);
  console.log(`      workers=${workers.length} firstWorkerStart=${firstWorker ? new Date(firstWorker).toISOString() : 'n/a'}`);
}
console.log(`--- ${RUNS.length - bad}/${RUNS.length} resolved correctly (no pinning) ---`);
console.log('note: the coordinator user prompt has no timestamp ⇒ firstAt != startedAt:');
const c = transcripts.find((t) => path.basename(t.file).startsWith('2026-12-05T21-59-03-608Z'));
console.log('  firstAt  =', new Date(firstAt(c)).toISOString());
console.log('  startedAt=', new Date(startedAt(c)).toISOString());
console.log('  lastAssist=', new Date(lastAssistantAt(c)).toISOString());
process.exit(bad ? 1 : 0);
