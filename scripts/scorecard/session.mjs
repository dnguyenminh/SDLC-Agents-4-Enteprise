// SA4E-445 — Nạp session (.pi/sessions/<tab>) + dựng "rows" (1 row / worker entry).
import fs from 'node:fs';
import path from 'node:path';
import { BENCH } from './benchmark.mjs';
import { readJsonFile, safe } from './json-io.mjs';
import { buildTranscript } from './transcript.mjs';
import { tab8 } from './util.mjs';
import { citesGolden, mentionsGolden, countExplicitClaims } from './claim.mjs';

// Public path giữ nguyên (`session.mjs`) — logic claim-aware nằm ở `claim.mjs`.
// Vòng 2.5: `citesGolden`/`mentionsGolden` ĐÃ ĐƯỢC NỐI thật (trước đó là dead code).
export { citesGolden, mentionsGolden };

export function loadSession(repoRoot, coordTabId) {
  const sessDir = path.join(repoRoot, '.pi', 'sessions', coordTabId);
  if (!fs.existsSync(sessDir)) throw new Error(`Không thấy session dir: ${sessDir}`);
  const indexFile = path.join(sessDir, 'worker-findings-index.json');
  const indexRes = readJsonFile(indexFile, `WARN: ${path.basename(indexFile)} không parse được (BOM/không phải JSON) — index rỗng, metric có thể sai`);
  const index = indexRes.ok ? indexRes.data : { entries: [] };
  const findingsDir = path.join(sessDir, 'findings');
  const tasksDir = path.join(sessDir, 'tasks');
  const findingFiles = fs.existsSync(findingsDir) ? fs.readdirSync(findingsDir) : [];
  const taskFiles = fs.existsSync(tasksDir) ? fs.readdirSync(tasksDir) : [];
  const jsonlDir = path.join(repoRoot, '.pi', 'sessions');
  const jsonlFiles = fs.readdirSync(jsonlDir).filter((f) => f.endsWith('.jsonl')).sort();
  const transcripts = jsonlFiles.map((f) => buildTranscript(path.join(jsonlDir, f)));
  return { sessDir, index, entries: index.entries ?? [], findingFiles, taskFiles, transcripts };
}

/** Tìm file của 1 worker theo tiền tố tab8 trong tên file. */
export function findFileByTab(files, t8) {
  return files.find((f) => f.endsWith(`-${t8}.md`)) || files.find((f) => f.includes(t8));
}

/** Ghép 1 entry của index với transcript worker (khớp timestamp kết thúc). */
export function mapEntriesToTranscripts(entries, transcripts) {
  const pairs = [];
  for (const e of entries) {
    const created = Date.parse(e.createdAt);
    if (!Number.isFinite(created)) continue;
    for (const t of transcripts) {
      if (!t.last) continue;
      const d = Math.abs(Date.parse(t.last.timestamp) - created);
      if (d <= 120000) pairs.push({ tab: e.workerTabId, entry: e, t, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  const usedT = new Set(), usedE = new Set(), map = new Map();
  for (const p of pairs) {
    if (usedT.has(p.t.file) || usedE.has(p.tab)) continue;
    usedT.add(p.t.file); usedE.add(p.tab); map.set(p.tab, p);
  }
  return map;
}

export function scopeIdOf(entry, brief) {
  for (const src of [entry.scope || '', brief || '']) {
    for (const s of BENCH.scopes) if (src.includes(s.path)) return s.id;
  }
  return null;
}

/**
 * Số finding worker KHAI BÁO.
 * - `entry.declaredCount` (host tự đếm) là nguồn sự thật khi có.
 * - Nếu không có: sentinel `FINDINGS: N` trong report.
 * - Fallback cuối: đếm marker `FINDING:` — kể cả khi nằm GIỮA dòng
 *   (`CONCLUSIONS: FINDING: …`, `FINAL REPORT CONCLUSIONS: FINDING: …`).
 */
export function declaredFindings(entry, findingText) {
  if (typeof entry.declaredCount === 'number') return entry.declaredCount;
  const m = findingText.match(/^\s*FINDINGS:\s*(\d+)/im);
  if (m) return Number(m[1]);
  return countExplicitClaims(findingText);
}

export function rowsFromEntries(session, map) {
  const rows = [];
  for (const e of session.entries) {
    const t8 = tab8(e.workerTabId);
    const fFile = findFileByTab(session.findingFiles, t8);
    const tFile = findFileByTab(session.taskFiles, t8);
    const findingText = fFile ? safe(path.join(session.sessDir, 'findings', fFile)) : '';
    const brief = tFile ? safe(path.join(session.sessDir, 'tasks', tFile)) : '';
    const pair = map.get(e.workerTabId);
    rows.push({
      tab8: t8, tabId: e.workerTabId, entry: e, findingText, brief,
      transcript: pair?.t ?? null, mapDeltaMs: pair?.d ?? null,
      scopeId: scopeIdOf(e, brief),
      declared: declaredFindings(e, findingText),
    });
  }
  return rows;
}
