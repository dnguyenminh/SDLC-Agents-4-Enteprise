// SA4E-445 — Nhận diện transcript coordinator (format CŨ + format MỚI sau Vòng-1).
//
// Format CŨ (Vòng-0): transcript coordinator chứa "callerTabId":"<coordTabId>".
// Format MỚI (sau Vòng-1): user message ĐẦU TIÊN của coordinator chứa
//   "[AUTO-DELEGATION] Plan (already shown to the user): …";
//   transcript WORKER có user message đầu bắt đầu bằng
//   "--- [DELEGATED TASK from your coordinator" và chứa
//   "from coordinator tab: <coordTabId>".
//
// ROOT CAUSE (D1): bộ đo chỉ dò needle format CŨ ⇒ trả null với format MỚI ⇒
// G1/I3 bị đo sai (false-pass). Không được để `coord = null` chảy tiếp.
//
// ROOT CAUSE (P0-3 / "coordinator bị cướp"): `.pi/sessions/` giữ transcript
// của MỌI run. Chọn coordinator bằng "assistant message cuối mới nhất" ⇒ khi
// đo một run CŨ (sau khi có run MỚI) thì lấy nhầm coordinator của run khác
// (bằng chứng thật: session `9b9af7b5` bị đo với coordinator của run #4).
// ⇒ Resolver DUY NHẤT, thứ tự ưu tiên theo độ tin cậy giảm dần:
//   1. legacy `callerTabId` (chính xác tuyệt đối);
//   2. cửa sổ CHẠY của manifest (nếu có);
//   3. ứng viên DUY NHẤT (không thể nhầm);
//   4. ứng viên đã SPAWN worker của tab này (needle chính xác);
//   5. "mới nhất" — chỉ còn khi không có tín hiệu nào khác.
//
// ROOT CAUSE (P0-4b / "giờ bắt đầu sai"): thời điểm bắt đầu của transcript
// KHÔNG lấy từ message đầu tiên (user prompt của coordinator không có
// `timestamp` ⇒ `firstAt` rơi về câu trả lời cuối, tức SAU cả worker) mà lấy
// từ TÊN FILE (`<ISO>-<uuid>.jsonl` = lúc tab được tạo).
import path from 'node:path';
import { textOf } from './transcript.mjs';
import { escapeRe } from './util.mjs';

const AUTO_DELEGATION = '[AUTO-DELEGATION]';
const DELEGATED_PREFIX = '--- [DELEGATED TASK from your coordinator';
/** The grace around the run window (a transcript may start a little earlier). */
const WINDOW_GRACE_MS = 120000;
/** The grace between the coordinator's plan and the first worker of the run. */
const WORKER_GRACE_MS = 60000;

/** Text của user message ĐẦU TIÊN (rỗng nếu transcript không có user message). */
export function firstUserText(t) {
  const first = t.msgs.find((m) => m.role === 'user');
  return first ? textOf(first) : '';
}

/** Transcript này có nhận task từ coordinator `coordTabId` không (⇒ là worker). */
export function isWorkerOf(t, coordTabId) {
  return new RegExp(`from coordinator tab:\\s*${escapeRe(coordTabId)}`).test(t.raw);
}

/** Ứng viên coordinator theo format MỚI (loại trừ mọi transcript worker). */
export function autoDelegationCandidates(transcripts, coordTabId) {
  return transcripts.filter((t) => {
    const text = firstUserText(t);
    if (!text.includes(AUTO_DELEGATION)) return false;
    if (text.startsWith(DELEGATED_PREFIX)) return false;
    return !isWorkerOf(t, coordTabId);
  });
}

/** Timestamp (ms) của assistant message CUỐI — 0 nếu transcript không có. */
export function lastAssistantAt(t) {
  const v = Date.parse(t.last?.timestamp ?? '');
  return Number.isFinite(v) ? v : 0;
}

/** Timestamp (ms) của message CUỐI (0 nếu transcript không có). */
export function lastAt(t) {
  const stamps = (t.msgs ?? []).map((m) => Date.parse(m.timestamp ?? '')).filter(Number.isFinite);
  return stamps.length ? Math.max(...stamps) : 0;
}

/** Timestamp (ms) của message ĐẦU TIÊN — 0 nếu transcript không có. */
export function firstAt(t) {
  const stamps = (t.msgs ?? []).map((m) => Date.parse(m.timestamp ?? '')).filter(Number.isFinite);
  return stamps.length ? Math.min(...stamps) : 0;
}

/**
 * Thời điểm transcript BẮT ĐẦU — đọc từ TÊN FILE (`<ISO>-<uuid>.jsonl`).
 *
 * WHY the file name and not the first message: the coordinator's FIRST user
 * message (the `[AUTO-DELEGATION] Plan`) carries NO `timestamp` ⇒ `firstAt`
 * falls back to the first TIMESTAMPED message, which for a coordinator is the
 * FINAL answer — i.e. AFTER its workers already ran. Measured on the live
 * run #4: the coordinator file `2026-12-05T21-59-03-608Z_*.jsonl` started at
 * 21:59:03 while `firstAt` said 22:00:10 (44 s too late, and 44 s AFTER the
 * first worker at 21:59:26) ⇒ the worker-time rule then picked the PREVIOUS
 * run's coordinator. The file name is the tab creation time ⇒ authoritative.
 */
export function startedAt(t) {
  const name = path.basename(t.file ?? '');
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/.exec(name);
  if (m) {
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]);
    if (Number.isFinite(ms)) return ms;
  }
  return firstAt(t);
}

/** Transcript này có CHỒNG LẤN cửa sổ chạy (± grace) không? */
export function overlapsWindow(t, win, graceMs = WINDOW_GRACE_MS) {
  if (!win) return false;
  const start = startedAt(t);
  const end = lastAt(t);
  if (!start || !end) return false;
  return start <= win.end + graceMs && end >= win.start - graceMs;
}

/**
 * Ứng viên coordinator đã SPAWN worker của tab này.
 *
 * Worker của run này được nhận diện CHÍNH XÁC (needle `from coordinator tab`),
 * nên coordinator của run này là ứng viên đứng NGAY TRƯỚC worker đầu tiên.
 */
export function coordinatorByWorkerTime(cands, workers) {
  const starts = workers.map(startedAt).filter((n) => n > 0);
  if (!starts.length || !cands.length) return null;
  const firstWorker = Math.min(...starts);
  const before = cands.filter((t) => { const ts = startedAt(t); return ts > 0 && ts <= firstWorker; });
  const pool = before.length ? before
    : cands.filter((t) => { const ts = startedAt(t); return ts > 0 && ts <= firstWorker + WORKER_GRACE_MS; });
  if (!pool.length) return null;
  return pool.sort((a, b) => startedAt(b) - startedAt(a))[0];
}

/** Kết quả "không xác định được coordinator" + lý do (diagnostics cho fail-loud). */
function noCoordinator(transcripts) {
  const reason = `không có transcript nào chứa "callerTabId":"<tab>" và không transcript nào có user message đầu chứa ${AUTO_DELEGATION} (đã quét ${transcripts.length} transcript)`;
  return { transcript: null, matchedBy: null, reason };
}

/** Chọn transcript coordinator THEO TÊN FILE (gate ghim transcript nó kiểm). */
export function pickByFile(transcripts, fileName) {
  const want = path.basename(String(fileName ?? ''));
  const found = transcripts.find((t) => path.basename(t.file ?? '') === want);
  if (found) return { transcript: found, matchedBy: 'pinned-file', reason: `matched:pinned-file (${want})` };
  return { transcript: null, matchedBy: null, reason: `không có transcript nào tên "${want}"` };
}

/**
 * Chọn transcript coordinator.
 * @param {object} opts `window` = {start,end} (ms) của run; `graceMs` = lề.
 * @returns {{transcript: object|null, matchedBy: string|null, reason: string}}
 *   `transcript` = null ⇒ KHÔNG xác định được ⇒ caller PHẢI fail-loud.
 */
export function pickCoordinator(transcripts, coordTabId, opts = {}) {
  const legacy = transcripts.find((t) => t.raw.includes(`"callerTabId":"${coordTabId}"`) && !isWorkerOf(t, coordTabId));
  if (legacy) return { transcript: legacy, matchedBy: 'caller-tab-id', reason: 'matched:caller-tab-id (format CŨ — transcript chứa callerTabId của tab này)' };
  const candidates = autoDelegationCandidates(transcripts, coordTabId);
  if (candidates.length === 0) return noCoordinator(transcripts);
  if (opts.window) {
    const inside = candidates.filter((t) => overlapsWindow(t, opts.window, opts.graceMs));
    if (inside.length) {
      const latest = [...inside].sort((a, b) => lastAssistantAt(b) - lastAssistantAt(a))[0];
      return { transcript: latest, matchedBy: 'auto-delegation-in-run-window', reason: `matched:auto-delegation-in-run-window (${inside.length}/${candidates.length} ứng viên nằm trong cửa sổ chạy)` };
    }
  }
  if (candidates.length === 1) return { transcript: candidates[0], matchedBy: 'auto-delegation-first-user', reason: `matched:auto-delegation-first-user (user message đầu chứa ${AUTO_DELEGATION}, không phải transcript worker)` };
  const workers = transcripts.filter((t) => isWorkerOf(t, coordTabId));
  const byTime = coordinatorByWorkerTime(candidates, workers);
  if (byTime) return { transcript: byTime, matchedBy: 'auto-delegation-before-workers', reason: `matched:auto-delegation-before-workers (ứng viên đã spawn ${workers.length} worker của tab này)` };
  const latest = [...candidates].sort((a, b) => lastAssistantAt(b) - lastAssistantAt(a))[0];
  return { transcript: latest, matchedBy: 'auto-delegation-first-user+latest-assistant', reason: `matched:auto-delegation-first-user+latest-assistant (${candidates.length} ứng viên — chọn transcript có assistant message cuối mới nhất)` };
}
