// SA4E-445 — Vòng 6.2 (bổ sung #2) — the SELF-CHECK FIXTURE (dùng chung).
//
// MỤC TIÊU: một workspace giả (tạm) mà công cụ đo chạy ĐÚNG như trên run thật —
// để kiểm chứng ngữ nghĩa đo mà KHÔNG cần run live (và KHÔNG ghi vào `.pi/` thật).
//
// NHÂN VẬT:
//   A = evidence(trip headroom) + `compaction-metrics.json`(trips:1) + event context-compaction
//       (start+end) + 1 block digest `Compaction·` ⇒ tripsSource=artifact · 1:1 OK · artifacts=OK
//   B = KHÔNG có gì ⇒ trips=0 · artifacts='N/A (0 trip)' (KHÔNG phải lỗi)
//   C = event context-compaction LẺ (start, không end) ⇒ note 'CÓ event lẻ (start≠end)'
//   D = evidence(trip) nhưng KHÔNG có artifact ⇒ FAIL-LOUD THẬT (bộ đếm không được giả định 0)
//
// LƯU Ý TRUNG THỰC: transcript của fixture là TỔNG HỢP (mô phỏng đúng shape của
// runtime) — chỉ dùng để kiểm tra READER của công cụ. Run thật có ghi event
// `context-compaction` vào transcript hay không thì công cụ đọc trực tiếp và báo cáo
// trung thực (0 khi runtime không ghi) — KHÔNG bịa số liệu ở đây.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The measurement CLI (the REAL tool). */
export const TOOL = path.join(HERE, 'round62-compaction-measurement.mjs');
/** The coordinator tab id of the fixture. */
export const COORD = 'coord-measure-0001';
/** The 4 fake workers of the fixture. */
export const WORKERS = {
  A: 'aaaaaaaa-0000-4000-8000-0000000000a1',
  B: 'bbbbbbbb-0000-4000-8000-0000000000b1',
  C: 'cccccccc-0000-4000-8000-0000000000c1',
  D: 'dddddddd-0000-4000-8000-0000000000d1',
};
/** The temp root approved for this workspace (the session temp dir). */
export function tempRoot() {
  const root = path.join(os.tmpdir(), 'opencode');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

/** ONE message record of a transcript. */
function msgLine(role, text, ts) {
  return JSON.stringify({ type: 'message', timestamp: ts, message: { role, content: [{ type: 'text', text }] } });
}

/** ONE `context-compaction` event record (the shape the runtime emits). */
function eventLine(phase, id, ts) {
  return JSON.stringify({ type: 'tool-event', timestamp: ts, event: { name: 'context-compaction', phase, id } });
}

/** The evidence records of ONE headroom trip (+ its companion digest record). */
export function tripRecords() {
  return {
    records: [
      { title: 'Batch Checkpoint: Token Headroom 70% Reached', description: 'TOKEN_HEADROOM_REACHED: Token usage has reached 70% of usable context budget.' },
      { title: 'Batch Tool Activity Digest', description: 'Tools: read_code_block×7 Trip reason: TOKEN_HEADROOM_REACHED' },
    ],
  };
}

/** Write ONE worker session dir (the evidence store + the metrics artifact). */
export function writeWorkerSession(root, tabId, opts) {
  const dir = path.join(root, '.pi', 'sessions', tabId);
  fs.mkdirSync(dir, { recursive: true });
  if (opts.evidence) fs.writeFileSync(path.join(dir, 'evidence-store.json'), JSON.stringify(tripRecords(), null, 2), 'utf8');
  if (opts.metrics) {
    // SA4E-445 Vòng 6.2 (TA fix F9): the artifact carries the FAILED folds too
    // (a counter — it is NEVER a FAIL-LOUD).
    // SA4E-445 Vòng 6.2 (HM4): it carries the SOURCE of the digest too
    // (`digestLlmSucceeded` vs `digestFallbackCount` — the blind spot).
    const metrics = {
      sessionId: tabId, trips: 1, compactionLlmCalls: 2, totalCompactionMs: 500,
      compactionFoldPasses: 1, compactionFoldFailed: opts.foldFailed ?? 0,
    };
    // SA4E-445 Vòng 6.2.1: `omitDigestCounters` mô phỏng artifact của run
    // TRƯỚC 6.2.1 (chưa có counter) ⇒ bộ đo phải in MISSING, KHÔNG phải 0.
    if (!opts.omitDigestCounters) {
      metrics.digestLlmSucceeded = opts.digestLlmSucceeded ?? 1;
      metrics.digestFallbackCount = opts.digestFallbackCount ?? 0;
    }
    fs.writeFileSync(path.join(dir, 'compaction-metrics.json'), `${JSON.stringify(metrics, null, 2)}\n`, 'utf8');
  }
}

/** Write the transcript of ONE worker (the delegated prompt + the events + the answer). */
export function writeWorkerTranscript(root, tabId, opts) {
  const sec = String(opts.sec ?? 10).padStart(2, '0');
  const file = path.join(root, '.pi', 'sessions', `2026-12-08T00-00-${sec}-000Z_${tabId}.jsonl`);
  const lines = [msgLine('user', `--- [DELEGATED TASK from your coordinator]\nfrom coordinator tab: ${COORD}`, `2026-12-08T00:00:${sec}.000Z`)];
  if (opts.digest) lines.push(msgLine('user', '----------------------Compaction· 3/5 ctx · 1.2k digest----------------------', `2026-12-08T00:00:${sec}.100Z`));
  if (opts.event) lines.push(eventLine('start', 'cmp-1', `2026-12-08T00:00:${sec}.200Z`));
  if (opts.event) lines.push(eventLine('end', 'cmp-1', `2026-12-08T00:00:${sec}.300Z`));
  if (opts.oddEvent) lines.push(eventLine('start', 'cmp-odd', `2026-12-08T00:00:${sec}.250Z`));
  lines.push(msgLine('assistant', 'done', `2026-12-08T00:00:${sec}.900Z`));
  fs.writeFileSync(file, `${lines.join('\n')}\n`, 'utf8');
  return file;
}

/** Write the coordinator transcript (the AUTO-DELEGATION format). */
export function writeCoordinator(root) {
  const file = path.join(root, '.pi', 'sessions', '2026-12-08T00-00-00-000Z_ffffffff-0000-4000-8000-00000000ffff.jsonl');
  const lines = [
    msgLine('user', '[AUTO-DELEGATION] Plan (already shown to the user): review', '2026-12-08T00:00:01.000Z'),
    msgLine('assistant', 'done', '2026-12-08T00:00:05.000Z'),
  ];
  fs.writeFileSync(file, `${lines.join('\n')}\n`, 'utf8');
  return file;
}

/** Write the worker-findings index (the worker tab id → its transcript). */
export function writeIndex(root, entries) {
  const dir = path.join(root, '.pi', 'sessions', COORD);
  fs.mkdirSync(dir, { recursive: true });
  const rows = entries.map((e) => ({ workerTabId: e.tabId, createdAt: `2026-12-08T00:00:${String(e.sec).padStart(2, '0')}.900Z` }));
  fs.writeFileSync(path.join(dir, 'worker-findings-index.json'), `${JSON.stringify({ entries: rows }, null, 2)}\n`, 'utf8');
}

/** Write the manifest of the fixture (the run window + the worker ids). */
export function writeManifest(root, tag, workerTabIds) {
  const file = path.join(root, `${tag}.entry.json`);
  const manifest = {
    schema: 'sa4e-445-live-e2e', coordTabId: COORD, workspaceRoot: root,
    startedAt: '2026-12-08T00:00:00.000Z', finishedAt: '2026-12-08T00:10:00.000Z', workerTabIds,
  };
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return file;
}

/** Build ONE fixture workspace (the clean one = A+B+C; the dirty one = D). */
export function buildFixture(root, spec) {
  fs.mkdirSync(path.join(root, '.pi', 'sessions'), { recursive: true });
  writeCoordinator(root);
  const workers = spec.workers.map((w) => {
    writeWorkerSession(root, w.tabId, {
      evidence: w.evidence, metrics: w.metrics, foldFailed: w.foldFailed,
      digestLlmSucceeded: w.digestLlmSucceeded, digestFallbackCount: w.digestFallbackCount,
      omitDigestCounters: w.omitDigestCounters,
    });
    writeWorkerTranscript(root, w.tabId, { sec: w.sec, event: w.event, oddEvent: w.oddEvent, digest: w.digest });
    return { tabId: w.tabId, sec: w.sec };
  });
  writeIndex(root, workers);
  const manifest = writeManifest(root, spec.tag, workers.map((w) => w.tabId));
  return { root, manifest, workers };
}

/** Run the measurement CLI (the REAL tool, a child process) on a fixture. */
export function runTool(manifestFile, outDir) {
  const tag = path.basename(manifestFile).replace('.entry.json', '');
  const r = spawnSync(process.execPath, [TOOL, '--tag', tag, '--manifest', manifestFile, '--out', outDir], {
    encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024,
  });
  const jsonFile = path.join(outDir, `round62-compaction-measurement-${tag}.json`);
  const mdFile = path.join(outDir, `round62-compaction-measurement-${tag}.md`);
  const report = fs.existsSync(jsonFile) ? JSON.parse(fs.readFileSync(jsonFile, 'utf8')) : null;
  const md = fs.existsSync(mdFile) ? fs.readFileSync(mdFile, 'utf8') : '';
  return { code: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '', report, md };
}
