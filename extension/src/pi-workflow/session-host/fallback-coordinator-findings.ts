/**
 * SA4E-445 UAT follow-up (Lane B) — the FINDINGS DETAIL section.
 *
 * THE USER COMPLAINT (UAT live): the report ended with "Dùng
 * `worker_findings_recall` để lấy đầy đủ findings từ KB" — the COORDINATOR
 * pushed its own retrieval work onto the USER. The report now CARRIES the
 * findings itself:
 *   1. the LOCAL copy of the worker report (the full text, never truncated);
 *   2. else the HOST's own recall excerpt (the host recalls — the user never
 *      has to call a tool from the chat);
 *   3. else an honest "no local copy" line.
 *
 * The raw thinking of a worker is NEVER dumped (BB6) — only the notice.
 */
import * as fs from 'node:fs';
import {
  isRawThinkingBody,
  isRawThinkingEntry,
  RAW_THINKING_NOTICE,
} from '../peer/worker-findings-recall-raw-thinking.js';
import type { WorkerFindingIndexEntry } from './worker-findings-types.js';

/** Max chars of ONE entry body inside the report. */
export const MAX_ENTRY_BODY_CHARS = 1500;

/**
 * Max chars of a ZERO-FINDING entry (the scope was checked — nothing found).
 *
 * SA4E-445 vá 4 (P0, mục 2c): the section budget is 8.000 chars; the entries
 * were printed in INDEX order, so the first scopes (all `FINDINGS: 0`, all
 * long) ate the whole budget and the scopes that carried the findings AND
 * the verdict were cut off entirely (LIVE EVIDENCE, session `979fa5f4`).
 */
export const MAX_ZERO_ENTRY_CHARS = 300;

/** Max chars of the whole findings-detail section. */
export const MAX_SECTION_CHARS = 8000;

/** The local copy of one worker report (undefined when it cannot be read). */
export function readLocalBody(entry: { localPath?: string }): string | undefined {
  if (!entry.localPath) return undefined;
  try {
    return fs.readFileSync(entry.localPath, 'utf8');
  } catch {
    return undefined;
  }
}

/** Split the host recall text into the per-KB-id parts (the recall labels them). */
export function splitRecallByKbId(text: string): Map<number, string> {
  const parts = new Map<number, string>();
  if (!text) return parts;
  const marks: Array<{ id: number; start: number; end: number }> = [];
  const re = /\[#(\d+)[^\]]*\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) marks.push({ id: Number(m[1]), start: m.index, end: re.lastIndex });
  marks.forEach((mark, i) => {
    const stop = i + 1 < marks.length ? marks[i + 1]!.start : text.length;
    const chunk = text.slice(mark.start, stop).trim();
    if (!parts.has(mark.id)) parts.set(mark.id, chunk);
  });
  return parts;
}

/** The header of one entry (role, scope, round, KB id, worker tab). */
function entryHeader(entry: WorkerFindingIndexEntry): string {
  const tab = (entry.workerTabId ?? '?').slice(0, 8);
  return `### ${entry.role} → ${entry.scope} (round ${entry.round}, kb #${entry.kbId ?? '?'}, tab ${tab})`;
}

/** The body of one entry: local copy → host recall → honest gap line. */
function pickBody(entry: WorkerFindingIndexEntry, parts: Map<number, string>, vi: boolean): string {
  const local = readLocalBody(entry);
  if (local !== undefined && local.trim().length > 0) return local;
  const recalled = entry.kbId !== null ? parts.get(entry.kbId) : undefined;
  if (recalled) return recalled;
  return vi
    ? `(không có bản local — KB #${entry.kbId ?? '?'})`
    : `(no local copy — KB #${entry.kbId ?? '?'})`;
}

/** True when the entry carries a finding or a verifier verdict. */
function hasFindingOrVerdict(entry: WorkerFindingIndexEntry): boolean {
  return (entry.declaredCount ?? 0) > 0 || (entry.verifiedCount ?? 0) > 0 || entry.verifier === true;
}

/** True when the entry is a scope that declared ZERO findings (nothing found). */
function isZeroFindingEntry(entry: WorkerFindingIndexEntry): boolean {
  return entry.declaredCount === 0 && (entry.verifiedCount ?? 0) === 0 && entry.verifier !== true;
}

/** The body as printed (raw thinking → notice; over-long → truncated). */
function renderBody(entry: WorkerFindingIndexEntry, body: string, vi: boolean): string {
  if (isRawThinkingEntry(entry) || isRawThinkingBody(body)) return RAW_THINKING_NOTICE;
  const cap = isZeroFindingEntry(entry) ? MAX_ZERO_ENTRY_CHARS : MAX_ENTRY_BODY_CHARS;
  if (body.length <= cap) return body;
  const rest = body.length - cap;
  const note = vi
    ? `(đã cắt bớt — còn ${rest} ký tự trong phần này chưa hiển thị)`
    : `(truncated — ${rest} more chars of this part not shown)`;
  return `${body.slice(0, cap)}\n${note}`;
}

/** One entry block (the header + the body). */
function entryBlock(entry: WorkerFindingIndexEntry, parts: Map<number, string>, vi: boolean): string[] {
  return [entryHeader(entry), '', renderBody(entry, pickBody(entry, parts, vi), vi)];
}

/** The title of the findings-detail section. */
function detailTitle(vi: boolean): string {
  return vi ? '## 🔎 Chi tiết findings của từng worker' : '## 🔎 Findings detail per worker';
}

/** The "N scopes not shown" note (a truncation is NEVER silent). */
function truncationNote(hidden: number, vi: boolean): string {
  return vi
    ? `(đã cắt bớt — còn ${hidden} scope chưa hiển thị)`
    : `(truncated — ${hidden} more scopes not shown)`;
}

/**
 * The entry blocks that fit into the section budget.
 *
 * SA4E-445 vá 4 (P0, mục 2c): the entries are printed in PRIORITY order — the
 * scopes that carry a finding or a verifier verdict FIRST, the `FINDINGS: 0`
 * scopes LAST (and only as a short summary). A block that does not fit is
 * SKIPPED (not a `break`) so a later, smaller block can still be printed.
 */
function fittingBlocks(
  index: readonly WorkerFindingIndexEntry[],
  parts: Map<number, string>,
  vi: boolean,
): string[][] {
  const ordered = [...index].sort((a, b) => Number(hasFindingOrVerdict(b)) - Number(hasFindingOrVerdict(a)));
  const blocks: string[][] = [];
  let used = 0;
  for (const entry of ordered) {
    const block = entryBlock(entry, parts, vi);
    const cost = block.join('\n').length + 2;
    if (used + cost > MAX_SECTION_CHARS) continue;
    blocks.push(block);
    used += cost;
  }
  return blocks;
}

/**
 * The FINDINGS DETAIL section of the deterministic report.
 *
 * @param index - The findings index of the session (one row per worker).
 * @param recallText - The host recall text (the per-entry excerpts).
 * @param vi - Vietnamese report (the language of the original request).
 */
export function findingsDetailSection(
  index: readonly WorkerFindingIndexEntry[],
  recallText: string,
  vi: boolean,
): string[] {
  if (index.length === 0) return [];
  const parts = splitRecallByKbId(recallText);
  const blocks = fittingBlocks(index, parts, vi);
  const lines = [detailTitle(vi), ''];
  for (const block of blocks) lines.push(...block, '');
  const hidden = index.length - blocks.length;
  if (hidden > 0) lines.push(truncationNote(hidden, vi));
  return lines;
}
