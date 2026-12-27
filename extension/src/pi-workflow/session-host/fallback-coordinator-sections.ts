/**
 * SA4E-445 BB3 — the SECTIONS of the deterministic coordinator report.
 *
 * The report is built from the REAL session data only:
 *   - `verified-findings.json` — the findings the HOST verified on disk (Z3);
 *   - the findings index — what every worker really did (per scope);
 *   - the agent runs — the workers that are still running.
 *
 * LIVE EVIDENCE (session `75098fd8`): the coordinator's report was English
 * for a Vietnamese request, dated `2026-08-09` (invented) and it CLAIMED 4
 * verified bugs that were only raw thinking (`UNSTRUCTURED THINKING FALLBACK`)
 * or `FINDINGS: 0`.
 */
import type { VerifiedFindingRecord } from '../peer/models/structured-finding.js';
import type { AgentRun } from '../peer/agent-run-types.js';
import { LIVE_AGENT_STATES } from '../peer/agent-runs.js';
import type { WorkerFindingIndexEntry } from './worker-findings-types.js';
import { realSessionDate } from './session-findings-anchor.js';
import { scopeStatus } from '../peer/worker-findings-status.js';
import { readLocalBody } from './fallback-coordinator-findings.js';

// SA4E-445 Vòng 2.5: `isVietnameseTask` now lives in the peer layer (ONE source
// of truth — the coordinator language flag reads it too). The public path of
// this module is UNCHANGED (it is re-exported).
export { isVietnameseTask } from '../peer/coordinator-language.js';

/** The verified body of one index entry (the local copy, else a short note). */
export function bodyOf(entry: { localPath?: string; chars: number; kbId?: number | null }): string {
  const local = readLocalBody(entry);
  if (local !== undefined) return local;
  return `(content not available locally — recall #${entry.kbId ?? '?'})`;
}

/**
 * The honest status of one worker scope (never a fake "VERIFIED").
 *
 * SA4E-445 PHẦN 18 (`R1`/`JJ32`/`JJ33`): the status is NOT re-derived here —
 * the 6-state rule lives in `worker-findings-status.ts` (ONE source). The old
 * `if (entry.error) return 'GAP (…)'` contradicted the section above it (the
 * scope was listed as a gap although its quote matched the disk).
 */
export function scopeStatusLabel(
  entry: WorkerFindingIndexEntry,
  body: string,
  index: readonly WorkerFindingIndexEntry[],
): string {
  const resolved = scopeStatus(entry, index);
  if (resolved === 'QUOTE-MATCHED') return 'QUOTE-MATCHED (quote checked on disk — pending verifier)';
  if (resolved === 'REFUTED') return 'REFUTED (verifier rejected finding)';
  if (resolved === 'VERIFIED') return 'VERIFIED (confirmed by verifier)';
  if (entry.error) return `GAP (${entry.error})`;
  if (/UNSTRUCTURED THINKING FALLBACK/i.test(body)) return 'UNSTRUCTURED FALLBACK (raw thinking — not verified)';
  if (/\bFINDINGS:\s*0\b/i.test(body)) return 'FINDINGS: 0 (checked — nothing found)';
  if (!body.trim()) return 'GAP (no report body)';
  return `reported (${entry.chars} chars — the detail is attached below)`;
}

/** The header of the deterministic report (the real session date). */
export function reportHeader(vi: boolean): string[] {
  const title = vi ? '## ⚠️ Báo cáo điều phối (tự động — lượt của mô hình đã bị cắt)' : '## ⚠️ Coordinator Report (auto-generated — model turn was interrupted)';
  const body = vi
    ? 'Lượt điều phối bị cắt ngắn (circuit-breaker / giới hạn suy nghĩ). Dưới đây là những gì worker thực sự tìm được:'
    : 'The coordinator turn was cut short (circuit-breaker / thinking budget). Here is what the workers REALLY found:';
  return [title, '', `Session date: ${realSessionDate()}`, '', body, ''];
}

/** One line per host-verified finding (file:line + severity + symptom). */
function verifiedLine(f: VerifiedFindingRecord): string {
  const symptom = (f.symptom ?? '').slice(0, 160);
  const cause = (f.root_cause ?? '').slice(0, 160);
  return `- **${f.id}** \`${f.file_path}:${f.start_line}-${f.end_line}\` — [${f.severity}] ${symptom} — ${cause}`;
}

/** The section of the quote-matched findings (the Z3 ground truth). */
export function verifiedSection(records: readonly VerifiedFindingRecord[], vi: boolean): string[] {
  if (records.length === 0) return [];
  // SA4E-445 PHẦN 18 (`JJ32`): `submit_finding` proves the QUOTE, never the
  // CLAIM — the title must not tell the reader "these defects are confirmed".
  const title = vi
    ? '## ✅ Đoạn trích khớp nguồn — chưa xác minh nội dung (Quote-matched Findings)'
    : '## ✅ Quote matched source — content not yet verified (Quote-matched Findings)';
  return [title, '', ...records.map(verifiedLine), ''];
}

/**
 * SA4E-454 dot 8.4 — the rows of the runs that DIED without any findings-index
 * entry (a verifier cut `stop=length` with `textLen=0` never ingests, so its
 * scope vanished from the report — dogfood 2026-12-16: Verifier #4
 * `checksum.ts` was missing from "Scopes checked"). Alive runs stay with
 * `aliveSection`; the rest get an honest NO REPORT row.
 */
function unreportedRunRows(runs: readonly AgentRun[], index: readonly WorkerFindingIndexEntry[], vi: boolean): string[] {
  const reported = new Set(index.map((e) => e.workerTabId).filter((id): id is string => !!id));
  const label = vi ? 'KHÔNG CÓ BÁO CÁO' : 'NO REPORT';
  const why = vi
    ? 'lượt chết trước khi ghi findings (retry/abort) — chưa kiểm chứng được gì'
    : 'the turn died before writing findings (retry/abort) — nothing verified';
  return runs
    .filter((r) => !LIVE_AGENT_STATES.has(r.state) && !reported.has(r.tabId))
    .map((r) => `| ${r.scope} | ${r.role}${r.verifier === true ? ' (verifier)' : ''} | ${r.round} | ${label} (${r.deathKind ?? r.state}) — ${why} |`);
}

/**
 * The honest per-scope table (the worker really checked — or really failed).
 *
 * SA4E-445 PHẦN 11 (EE8) — THE CONTRADICTORY REPORT:
 *   the section always printed `**INSUFFICIENT VERIFIED DATA**`, even when
 *   the report ABOVE it already listed the host-verified findings ⇒ the
 *   report contradicted itself. The marker only appears when there is really
 *   no verified finding.
 *
 * SA4E-454 dot 8.4: `unreportedRuns` (the agent registry) adds the dead runs
 * that never reached the findings index — no scope disappears silently.
 */
export function scopeSection(
  index: readonly WorkerFindingIndexEntry[], vi: boolean, hasVerified = false,
  unreportedRuns: readonly AgentRun[] = [],
): string[] {
  const deadRows = unreportedRunRows(unreportedRuns, index, vi);
  if (index.length === 0 && deadRows.length === 0) return [];
  const title = vi
    ? (hasVerified ? '## 📋 Phạm vi đã kiểm tra' : '## 📋 Phạm vi đã kiểm tra (chưa có phát hiện nào khớp trích dẫn)')
    : (hasVerified ? '## 📋 Scopes checked' : '## 📋 Scopes checked (no quote-matched finding)');
  const head = vi ? '| Phạm vi | Vai trò | Vòng | Trạng thái |' : '| Scope | Role | Round | Status |';
  const sep = '|---|---|---|---|';
  const rows = index.map((e) => `| ${e.scope} | ${e.role} | ${e.round} | ${scopeStatusLabel(e, bodyOf(e), index)} |`);
  const marker = hasVerified ? [] : ['**INSUFFICIENT VERIFIED DATA**', ''];
  return [title, '', ...marker, head, sep, ...rows, ...deadRows, ''];
}

/** The "still running" section of the deterministic report. */
export function aliveSection(runs: ReadonlyArray<{ role: string; scope: string; state: string }>, vi: boolean): string[] {
  const alive = runs.filter((r) => r.state === 'running' || r.state === 'spawning');
  if (alive.length === 0) return [];
  return ['', vi ? '### Vẫn đang chạy:' : '### Still running:', ...alive.map((r) => `- ${r.role} → ${r.scope} (${r.state})`)];
}

/**
 * The footer of the deterministic report.
 *
 * SA4E-445 UAT follow-up (Lane B): the OLD footer told the USER to call
 * `worker_findings_recall` ("Dùng `worker_findings_recall` để lấy đầy đủ
 * findings từ KB") — the coordinator pushed its OWN work onto the user. The
 * findings are now ATTACHED to this report (the detail section above), so the
 * footer states that no tool call is needed.
 */
export function reportFooter(vi: boolean): string[] {
  const note = vi
    ? '*Các findings đã được đính kèm trong báo cáo này — bạn KHÔNG cần gọi tool nào.*'
    : '*The findings are already attached to this report — you do NOT need to call any tool.*';
  return ['', '---', note];
}
