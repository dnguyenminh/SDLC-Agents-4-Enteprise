/** Merge worker turns and build evidence grounded in successful file reads. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildTempKbSynthesisContext } from '../session-host/temp-kb-validator.js';
import { WORKER_SYNTHESIS_PROMPT } from './worker-prompts.js';
import { isTripBannerOnly } from './worker-intent-filter.js';
import { canonicalPath, pathKey } from './worker-path-key.js';
import { verifiedReadFilesWithRanges } from './worker-read-coverage.js';
import type { WorkerFinalResult, WorkerLoopSessionContext, WorkerTurnResult } from './worker-work-loop-types.js';

export function mergeTurns(prev: WorkerFinalResult, next: WorkerTurnResult): WorkerFinalResult {
  const rawText = (next.text ?? '').trim();
  const nextText = isTripBannerOnly(rawText) ? '' : rawText;
  const nextTools = next.toolCalls?.length ?? 0;
  const completed = nextText.length > 0 || nextTools > 0;
  return {
    text: nextText.length > 0 ? next.text! : prev.text,
    toolCalls: [...(prev.toolCalls ?? []), ...(next.toolCalls ?? [])],
    stopReason: next.stopReason ?? (completed ? 'stop' : prev.stopReason),
    tripped: next.tripped ?? (completed ? false : prev.tripped),
    tripReason: next.tripReason ?? (completed ? undefined : prev.tripReason),
    usedTokens: next.usedTokens ?? prev.usedTokens,
  };
}

function readPathExists(workspaceRoot: string | undefined, key: string): boolean {
  if (!workspaceRoot || !key) return false;
  try { return fs.existsSync(path.resolve(workspaceRoot, key)); } catch { return false; }
}

function scopePath(scope?: string): string {
  const tail = (scope ?? '').split('→').pop() ?? '';
  return pathKey(tail.replace(/\s+\((?:retry|verify)\)\s*$/g, '').replace(/[\\/]+$/, ''));
}

function insideScope(file: string, sessionCtx?: WorkerLoopSessionContext): boolean {
  const scope = scopePath(sessionCtx?.scope);
  if (!scope) return true;
  const key = pathKey(file);
  return key === scope || key.startsWith(`${scope}/`);
}

function callFailed(raw: unknown): boolean {
  const call = raw as { isError?: unknown; result?: unknown; error?: unknown };
  const text = `${call.result ?? ''}${call.error ?? ''}`;
  return call.isError === true || /OUT_OF_SCOPE|FILE_NOT_FOUND|\bENOENT\b|"status"\s*:\s*"error"/i.test(text);
}

function successfulRead(raw: unknown, file: string, sessionCtx?: WorkerLoopSessionContext): boolean {
  return !callFailed(raw) && insideScope(file, sessionCtx) && readPathExists(sessionCtx?.workspaceRoot, file);
}

/** Existing, in-scope files whose read calls did not fail. */
function ledgerVerifiedFiles(ctx: WorkerLoopSessionContext): string[] {
  if (!ctx.sessionId || !ctx.workspaceRoot) return [];
  return verifiedReadFilesWithRanges(ctx.sessionId, ctx.workspaceRoot)
    .map((r) => r.path).filter((file) => insideScope(file, ctx)).slice(0, 20);
}

function traceVerifiedFiles(result: WorkerTurnResult, ctx: WorkerLoopSessionContext): string[] {
  const seen = new Map<string, string>();
  for (const raw of result.toolCalls ?? []) {
    const call = raw as { name?: unknown; arguments?: Record<string, unknown> };
    if (call.name !== 'read' && call.name !== 'read_code_block') continue;
    const key = canonicalPath(String(call.arguments?.path ?? call.arguments?.file_path ?? ''));
    if (!key || seen.has(pathKey(key)) || !successfulRead(raw, key, ctx)) continue;
    seen.set(pathKey(key), key);
  }
  return [...seen.values()].slice(0, 20);
}

export function verifiedReadFiles(
  result: WorkerTurnResult, workspaceRoot?: string, sessionCtx?: WorkerLoopSessionContext,
): string[] {
  const ctx = sessionCtx ?? { workspaceRoot };
  const ledgerFiles = ledgerVerifiedFiles(ctx);
  const traceFiles = traceVerifiedFiles(result, ctx);
  // Merge: prefer ledger files, then add trace files not already in ledger.
  const ledgerSet = new Set(ledgerFiles);
  const merged = [...ledgerFiles];
  for (const f of traceFiles) if (!ledgerSet.has(f)) merged.push(f);
  return merged.slice(0, 20);
}

interface Trace { existing: string[]; missing: string[] }
function toolTraceLines(result: WorkerTurnResult, sessionCtx?: WorkerLoopSessionContext): Trace {
  const existing = verifiedReadFiles(result, sessionCtx?.workspaceRoot, sessionCtx);
  const verified = new Set(existing.map(pathKey));
  const missing: string[] = [];
  const seenMissing = new Set<string>();
  for (const raw of result.toolCalls ?? []) {
    const call = raw as { name?: unknown; arguments?: Record<string, unknown> };
    if (call.name !== 'read' && call.name !== 'read_code_block') continue;
    const file = canonicalPath(String(call.arguments?.path ?? call.arguments?.file_path ?? ''));
    const key = pathKey(file);
    if (!file || verified.has(key) || seenMissing.has(key) || readPathExists(sessionCtx?.workspaceRoot, file)) continue;
    seenMissing.add(key);
    missing.push(`- ${String(call.name)}(${file})`);
  }
  return { existing: existing.map((f) => `- read(${f})`), missing };
}

/** Shared synthesis + forced-turn digest and tool trace (one source of truth). */
export function synthesisEvidenceBlock(result: WorkerTurnResult, sessionCtx?: WorkerLoopSessionContext): string {
  const { existing, missing } = toolTraceLines(result, sessionCtx);
  const parts: string[] = [];
  if (existing.length) parts.push(`VERIFIED EXISTING files you actually read (ONLY cite from this list):\n${existing.join('\n')}`);
  if (missing.length) parts.push(`MISSING paths that FAILED ENOENT (NEVER cite these):\n${missing.join('\n')}`);
  const tempKb = buildTempKbSynthesisContext(sessionCtx?.sessionId, sessionCtx?.workspaceRoot);
  if (tempKb) parts.push(tempKb);
  return parts.join('\n\n');
}

export function synthesisPromptFor(result: WorkerTurnResult, sessionCtx?: WorkerLoopSessionContext): string {
  const evidence = synthesisEvidenceBlock(result, sessionCtx);
  const directive = 'Do NOT cite lines you cannot currently see in context; if none are visible, return FINDINGS: 0.';
  return [WORKER_SYNTHESIS_PROMPT, directive, evidence].filter(Boolean).join('\n\n');
}
