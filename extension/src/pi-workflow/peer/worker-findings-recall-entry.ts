import { debugError } from '../../debug-logger.js';
import * as fs from 'node:fs';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { type WorkerFindingsKbPort } from './worker-findings-kb-port.js';
import type { BriefLlm } from './subagent-prompt.js';
import { withReasoningHeadroom } from './llm-output-budget.js';
import { formatCheck, refsOf, verifyFinding } from './finding-verify.js';
import { stripCrossValidationBlock } from './worker-report-shape.js';
import { selectByQuerySections } from './recall-sections.js';
import { detectScopeMismatch } from './recall-scope-mismatch.js';
import { detectRoundConflicts } from './finding-round-conflict.js';
import { foldResults, type RecalledPart } from './worker-findings-recall-fold.js';
import { loadBody, recallKb, type BodyOutcome } from './worker-findings-recall-body.js';
import {
  getCachedSelection,
  isRecallLlmTimedOut,
  markRecallLlmTimedOut,
  recallLlmTimeoutMs,
  selectionKey,
  setCachedSelection,
  withLlmTimeout,
} from './recall-cache.js';
import { targetEntries } from './worker-findings-recall-target.js';
import { isRawThinkingEntry, isRawThinkingBody, RAW_THINKING_NOTICE } from './worker-findings-recall-raw-thinking.js';
import { pullLatestVerifierSummary } from './worker-findings-recall-verifier.js';
import { refutedBanner } from './recall-refuted-banner.js';
// SA4E-445 W2/W7: re-export the extracted helpers (the public API is unchanged).
export { selectByQuerySections } from './recall-sections.js';
export { detectScopeMismatch } from './recall-scope-mismatch.js';
import type { RecallRequest, RecallResult } from './worker-findings-recall-types.js';
/** Marker the selector returns when an entry has nothing relevant. */
const NONE = 'NO RELEVANT FINDINGS';
/** Chars of an irrelevant entry shown so the coordinator knows what it contains. */
const NONE_EXCERPT_CHARS = 300;
/** Header line identifying one entry in the recalled text. */
function label(e: WorkerFindingIndexEntry): string {
  const tab = e.workerTabId ? ` tab:${e.workerTabId.slice(0, 8)}` : '';
  return `[#${e.kbId}${tab} ${e.scope} r${e.round}${e.verifier ? ' verdicts' : ''}]`;
}
/** K2: the short notice for a raw-thinking entry — never the monologue/code. */
function rawThinkingNotice(e: WorkerFindingIndexEntry): RecalledPart {
  return { text: `${label(e)} ${RAW_THINKING_NOTICE}`, viaLlm: false, irrelevant: true, verified: false, refs: [] as string[] };
}
/** LLM selection of the parts of ONE entry that answer the query. */
async function selectRelevant(llm: BriefLlm, query: string, body: string, cap: number): Promise<string> {
  const out = await llm.chat([
    { role: 'system', content: 'You extract evidence for a coordinator. From the worker output, copy ONLY the parts that answer the ' +
      'QUESTION: keep file:line, symptom, root cause and any [CONFIRMED]/[REFUTED]/[CORRECTED] verdict verbatim. ' +
      `Never add facts. If nothing is relevant reply exactly "${NONE}". Max ${cap} chars, no preamble.` },
    { role: 'user', content: `QUESTION: ${query}\n\nWORKER OUTPUT:\n${body}` },
  ], { maxTokens: withReasoningHeadroom(Math.ceil(cap / 3)) }); // ~3 chars/token + reasoning headroom
  return out.trim();
}

/** Drop mem_get's "#id [TYPE] …/Tier: …" header lines, keep the stored content. */
function stripKbHeader(body: string): string {
  return body.split('\n').filter((l) => !/^#\d+ \[|^Tier: /.test(l.trim())).join(' ').replace(/\s+/g, ' ').trim();
}

/** SA4E-445 X2: LLM selection with cache + timeout fallback. */
async function selectWithLlm(
  kb: WorkerFindingsKbPort, e: WorkerFindingIndexEntry, req: RecallRequest,
  cap: number, cleanBody: string, excerpt: string, llm: BriefLlm,
): Promise<{ text: string; viaLlm: boolean }> {
  const sKey = selectionKey(req.workspaceRoot, req.sessionId, e.kbId!, req.query);
  const cached = getCachedSelection(kb, sKey);
  if (cached !== undefined) return { text: cached.slice(0, cap), viaLlm: true };
  try {
    const selected = await withLlmTimeout(selectRelevant(llm, req.query, cleanBody, cap), recallLlmTimeoutMs(), excerpt);
    if (selected === excerpt) markRecallLlmTimedOut(req.workspaceRoot, req.sessionId);
    setCachedSelection(kb, sKey, selected);
    return { text: selected.slice(0, cap), viaLlm: selected !== excerpt };
  } catch (err) {
    debugError(`[WorkerFindingsRecall] LLM selection failed for #${e.kbId} — query-aware excerpt returned`, err as Error);
    markRecallLlmTimedOut(req.workspaceRoot, req.sessionId);
    setCachedSelection(kb, sKey, excerpt);
    return { text: excerpt, viaLlm: false };
  }
}

async function pickParts(kb: WorkerFindingsKbPort, e: WorkerFindingIndexEntry, req: RecallRequest, cap: number, body: string, llm?: BriefLlm): Promise<{ text: string; viaLlm: boolean }> {
  const cleanBody = stripCrossValidationBlock(body ?? '').trim() || body;
  const excerpt = selectByQuerySections(cleanBody, req.query, cap);
  if (!llm || cleanBody.length <= cap || isRecallLlmTimedOut(req.workspaceRoot, req.sessionId)) return { text: excerpt, viaLlm: false };
  return await selectWithLlm(kb, e, req, cap, cleanBody, excerpt, llm);
}

async function selectPart(kb: WorkerFindingsKbPort, e: WorkerFindingIndexEntry, req: RecallRequest, cap: number, body: string, llm?: BriefLlm): Promise<RecalledPart> {
  const check = verifyFinding(body, req.workspaceRoot);
  const marker = formatCheck(check);
  const refs = refsOf(body);
  const overhead = label(e).length + marker.length + 4;
  const bodyCap = Math.max(0, cap - overhead);
  const picked = await pickParts(kb, e, req, bodyCap, body, llm);
  if (!picked.text || picked.text.startsWith(NONE)) {
    const head = stripKbHeader(body).slice(0, Math.min(NONE_EXCERPT_CHARS, bodyCap));
    return { text: `${label(e)} ${NONE} for this question. Entry begins: ${head} ${marker}`, viaLlm: picked.viaLlm, irrelevant: true, verified: check.verified, refs };
  }
  return { text: `${label(e)}\n${picked.text.slice(0, bodyCap)}\n${marker}`, viaLlm: picked.viaLlm, verified: check.verified, refs };
}

/** SA4E-445 X3: read the local copy of an entry the KB dropped (kbId null). */
async function recallFromLocalPath(e: WorkerFindingIndexEntry, req: RecallRequest, cap: number, llm?: BriefLlm): Promise<RecalledPart> {
  if (!e.localPath) return { text: `${label(e)} RECALL ERROR: this entry was never stored (no KB id).`, viaLlm: false, irrelevant: true, verified: false, refs: [] };
  try {
    const body = fs.readFileSync(e.localPath, 'utf8');
    if (isRawThinkingBody(body)) return rawThinkingNotice(e); // K2: local-copy path
    return await selectPart({ callTool: async () => '' } as never, e, req, cap, body, llm);
  } catch {
    return { text: `${label(e)} RECALL ERROR: local copy unreadable.`, viaLlm: false, irrelevant: true, verified: false, refs: [] };
  }
}
/** Recall one entry: fetch from KB, then LLM-select (plain excerpt fallback). */
async function recallOne(e: WorkerFindingIndexEntry, req: RecallRequest, cap: number, llm?: BriefLlm): Promise<RecalledPart> {
  if (e.kbId === null) return await recallFromLocalPath(e, req, cap, llm);
  const mismatch = req.ids?.length ? detectScopeMismatch(e, req.query) : undefined;
  if (mismatch) return { text: mismatch, viaLlm: false, irrelevant: true, verified: false, refs: [] as string[] };
  const banner = refutedBanner(e, req.sessionId, req.workspaceRoot ?? '');
  const verifierSummary = await pullLatestVerifierSummary(e, req, req.workspaceRoot ?? '');
  if (isRawThinkingEntry(e)) return rawThinkingNotice(e); // K2: banner/raw-thinking row
  const kb = recallKb();
  const outcome = await loadBody(kb, e, req);
  if (!outcome.ok) {
    return { text: `${label(e)} RECALL ERROR: ${outcome.gap}`, viaLlm: false, irrelevant: true, verified: false, refs: [] as string[] };
  }
  if (isRawThinkingBody(outcome.body)) return rawThinkingNotice(e); // K2: raw-thinking body in KB
  const baseText = await selectPart(kb, e, req, cap, outcome.body, llm);
  const withBanner = banner ? `${banner}\n${baseText.text}` : baseText.text;
  if (verifierSummary) {
    return { text: `${verifierSummary}\n${withBanner}`, viaLlm: baseText.viaLlm, verified: baseText.verified, refs: baseText.refs };
  }
  return { ...baseText, text: withBanner };
}

/**
 * SA4E-454 dot 8 (UAT dogfood #2): the selector LLM calls of ONE recall run
 * through a worker pool — never more than 3 in flight. 11–15 parallel calls
 * stormed the cloud and all timed out at 20 s; 3 stay under the rate limit.
 */
const MAX_PARALLEL_RECALLS = 3;

/** Promise.allSettled with bounded concurrency; result order matches `items`. */
async function mapPool<T, R>(
  items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      try { results[i] = { status: 'fulfilled', value: await fn(items[i]!, i) }; }
      catch (err) { results[i] = { status: 'rejected', reason: err }; }
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * SA4E-454 dot 8: per-entry char caps. When the entries' REAL lengths fit
 * inside maxChars (e.g. ~30 KB on a 128K tier), every entry gets its FULL
 * size — no hard even-split that truncates long entries while short ones
 * waste budget. Otherwise the budget is split evenly as before.
 */
function capsFor(rows: readonly WorkerFindingIndexEntry[], maxChars: number): number[] {
  // SA4E-454 dot 8.1 Muc 1: budget 80 chars of overhead per entry — selectPart
  // subtracts `label(e).length + marker.length + 4` (~label+72) from the cap it
  // receives, and `even` must NOT subtract the overhead a SECOND time or the
  // 16K profile (maxChars=6000, 17 entries) collapses to ~13 body chars/entry.
  const overhead = rows.map((e) => label(e).length + 80);
  const total = rows.reduce((s, e, i) => s + e.chars + overhead[i]!, 0) + 240;
  const even = Math.max(60, Math.floor((maxChars - Math.max(0, rows.length - 1) * 2 - 240) / rows.length));
  if (total > maxChars) return rows.map(() => even);
  // Fits: each entry gets its recorded size — but NEVER below the even share:
  // the index `chars` can UNDERREPORT the stored body, and a too-small cap
  // would truncate the text or trigger a pointless LLM call (regression).
  return rows.map((e, i) => Math.max(even, Math.min(e.chars + overhead[i]!, maxChars - 240)));
}

/** Recall the parts of a session's worker findings that answer `query`. */
export async function recallWorkerFindings(req: RecallRequest, llm?: BriefLlm): Promise<RecallResult> {
  const { rows, gaps } = targetEntries(req);
  if (rows.length === 0) {
    const text = gaps.length > 0 ? `Nothing recalled: ${gaps.join('; ')}` : 'No stored worker findings for this session.';
    return { text, usedIds: [], gaps, selectedByLlm: false, verified: {}, roundConflicts: [] };
  }
  const caps = capsFor(rows, req.maxChars);
  const settled = await mapPool(rows, MAX_PARALLEL_RECALLS, (e, i) => recallOne(e, req, caps[i]!, llm));
  const agg = foldResults(settled, rows, gaps);
  const roundConflicts = detectRoundConflicts(agg.citations);
  const head = roundConflicts.length > 0 ? `${roundConflicts.join('\n')}\n\n` : '';
  const body = agg.parts.length > 0 ? agg.parts.join('\n\n') : `${NONE} for: ${req.query}`;
  const text = `${head}${body}`.slice(0, req.maxChars);
  return { text, usedIds: agg.usedIds, gaps, selectedByLlm: agg.allViaLlm, verified: agg.verified, roundConflicts };
}
