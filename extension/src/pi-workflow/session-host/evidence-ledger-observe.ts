/**
 * SA4E-445 JJ6 — Evidence ledger observer helper.
 *
 * This module exposes the ledger-write call that MUST happen BEFORE the early
 * returns in observeToolEnd (checkTokenHeadroom / maxCalls). Per blueprint:
 * "extract the ledger-write call into a NEW file you own ... and REPORT the
 * exact one-line wiring that Lane C must add in repetitive-guard-events.ts".
 *
 * The wiring Lane C must add (before line 90 in observeToolEnd):
 *   recordEvidenceResultBeforeCheckpoint(ctx, e, toolName, args, failed);
 *
 * AC JJ6:
 * 1. `code_search("ExpressionAstBuilder")` trả object MCP chứa "Found 1 results..." 
 *    ⇒ ledger entry có `found: true` và `symbols: ["ExpressionAstBuilder"]`.
 * 2. `read_code_block` trả `FILE_NOT_FOUND` hoặc `OUT_OF_SCOPE` (`isError: true`) ⇒ 
 *    ledger entry có `found: false` và **không** có `contentHash`.
 * 3. Lần `read_code_block` cuối cùng vừa chạm ngưỡng `checkTokenHeadroom` ở `observeToolEnd` ⇒ 
 *    **vẫn được ghi đầy đủ vào `evidence-ledger.json``.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { recordToolResult, saveLedger, type LedgerEntry } from '../peer/evidence-ledger.js';
import { isTerminalToolName, recordCommandExec } from '../peer/evidence-ledger-command.js';
import { resultToText } from './failure-class-tracker.js';
import type { GuardContext } from './repetitive-guard-context.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';

/** Build the tool live event object for ledger recording. */
function buildLedgerEvent(
  e: ToolEventPayload,
  toolName: string,
  args: unknown,
  failed: boolean,
): ToolLiveEvent {
  const argsObj = (args && typeof args === 'object') ? args as Record<string, unknown> : {} as Record<string, unknown>;
  return {
    phase: 'end',
    id: String(e.toolCallId ?? ''),
    name: toolName,
    args: argsObj,
    result: resultToText(e.result),
    isError: failed,
  };
}

/** Tool live event payload (raw event from observeToolEnd - has toolCallId, not id). */
interface ToolEventPayload {
  toolCallId?: string;
  toolName?: string;
  args?: unknown;
  result?: unknown;
  isError?: boolean;
  [key: string]: unknown;
}

/**
 * Record the evidence ledger entry and save BEFORE any early return in observeToolEnd.
 * This ensures the LAST read is not dropped when checkTokenHeadroom / maxCalls trips.
 *
 * @param ctx - The guard context with ledger and workspace root
 * @param e - The tool end event (Record with toolCallId, same as repetitive-guard-events.ts)
 * @param toolName - The name of the tool
 * @param args - The tool arguments
 * @param failed - Whether the tool call failed
 * @returns the ledger entries captured BEFORE this result was recorded — the
 *   snapshot the repeated-read coverage must compare against. SA4E-445 Part 18:
 *   `recordToolResult` mutates `entries` in place, so a read recorded here
 *   would otherwise be "covered" by itself and trip REPEATED_READ on the FIRST
 *   read of a range.
 */
export function recordEvidenceResultBeforeCheckpoint(
  ctx: GuardContext,
  e: ToolEventPayload,
  toolName: string,
  args: unknown,
  failed: boolean,
): readonly LedgerEntry[] {
  if (!ctx.ledger) return [];

  const prior = [...ctx.ledger.entries];
  // SA4E-454 M2 (H3): a TERMINAL call is recorded as a `command-exec` entry
  // with the REAL command + exit code (the Execution Proof Gate reads it).
  if (isTerminalToolName(toolName)) {
    recordCommandExec(
      ctx.ledger, toolName,
      (args && typeof args === 'object') ? args as Record<string, unknown> : undefined,
      e.result, failed,
    );
    saveLedger(ctx.ledger);
    return prior;
  }
  const eventObj = buildLedgerEvent(e, toolName, args, failed);
  recordToolResult(ctx.ledger, eventObj, ctx.workspaceRoot ?? '');
  saveLedger(ctx.ledger);
  return prior;
}