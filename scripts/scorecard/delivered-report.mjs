// SA4E-445 — Artifact "báo cáo đã deliver cho user" do HOST ghi (Lane B).
//
// CONTRACT (dùng chung — KHÔNG tự đặt tên khác):
//   <repoRoot>/.pi/sessions/<coordTabId>/delivered-report.json
//   { "deliveredAt": "2026-12-04T04:23:11.000Z",
//     "source": "fallback-coordinator-report",
//     "report": "<toàn bộ text đã deliver cho user>" }
//
// ROOT CAUSE (D4): transcript coordinator có thể chết im lặng (stop=aborted, không
// có text) NHƯNG host vẫn đã deliver báo cáo aggregate cho user ⇒ bộ đo không thấy
// "user đã nhận báo cáo" ⇒ G1/I3 đo sai. Artifact là nguồn sự thật bổ sung.
//
// FRESHNESS: artifact chỉ được dùng khi deliveredAt >= timestamp assistant message
// CUỐI của transcript coordinator (artifact cũ hơn lượt model cuối ⇒ bỏ qua:
// coi như lượt cuối đã chết im lặng).
import fs from 'node:fs';
import path from 'node:path';
import { parseJsonText, safe } from './json-io.mjs';
import { relPath } from './paths.mjs';

const ARTIFACT_NAME = 'delivered-report.json';

/** Đường dẫn tuyệt đối của artifact trong session dir của coordinator. */
export function artifactPath(repoRoot, coordTabId) {
  return path.join(repoRoot, '.pi', 'sessions', coordTabId, ARTIFACT_NAME);
}

/** Đọc artifact — parse hỏng ⇒ coi như KHÔNG có (KHÔNG crash, KHÔNG cảnh báo). */
function readArtifact(repoRoot, coordTabId) {
  const file = artifactPath(repoRoot, coordTabId);
  if (!fs.existsSync(file)) return null;
  try {
    const data = parseJsonText(safe(file));
    if (!data || typeof data !== 'object') return null;
    return { data, file };
  } catch {
    return null; // artifact là optional ⇒ parse hỏng KHÔNG được làm hỏng cả lần đo
  }
}

/** Artifact còn fresh so với lượt model cuối không? */
export function isFresh(deliveredAt, lastAssistantTimestamp) {
  if (!lastAssistantTimestamp) return true; // không có gì để so ⇒ dùng artifact
  const d = Date.parse(deliveredAt ?? '');
  if (!Number.isFinite(d)) return false;
  const t = Date.parse(lastAssistantTimestamp);
  if (!Number.isFinite(t)) return true;
  return d >= t;
}

/**
 * Nạp artifact + quyết định dùng hay không.
 * @returns {{used:boolean, stale:boolean, file:string|null, deliveredAt:string|null,
 *            source:string|null, report:string}}
 */
export function loadDeliveredReport(repoRoot, coordTabId, lastAssistantTimestamp) {
  const found = readArtifact(repoRoot, coordTabId);
  if (!found) return { used: false, stale: false, file: null, deliveredAt: null, source: null, report: '' };
  const { data, file } = found;
  const deliveredAt = typeof data.deliveredAt === 'string' ? data.deliveredAt : null;
  const source = typeof data.source === 'string' ? data.source : null;
  const report = typeof data.report === 'string' ? data.report : '';
  const stale = !isFresh(deliveredAt, lastAssistantTimestamp);
  return { used: !stale, stale, file: relPath(repoRoot, file), deliveredAt, source, report };
}
