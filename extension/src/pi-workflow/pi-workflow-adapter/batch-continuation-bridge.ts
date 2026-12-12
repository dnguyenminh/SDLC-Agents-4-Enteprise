/**
 * BatchContinuationBridge — Connects batch exploration checkpoints with
 * autonomous continuation turns and final synthesis reviews.
 */
import * as crypto from 'node:crypto';
import type { StreamHandler } from '../../mcp/stream-handler.js';
import {
  buildBatchNoticeText,
  buildBatchContinuationPrompt,
  buildLoopNoticeText,
  type StreamLoopKind,
} from '../stream-loop-continuation.js';
import {
  buildFinalSynthesisPrompt,
  buildFinalSynthesisNoticeText,
  formatEvidenceList,
} from '../session-host/final-synthesis-reviewer.js';
import { getOrCreateEvidenceStore } from '../session-host/session-evidence-store.js';
import type { TripResultLike } from '../turn-trip.js';

/**
 * SA4E-445 (S2) — prefer the STRUCTURED trip metadata written by the guards.
 * The text scan stays only as a fallback for legacy results / test doubles,
 * because `⚠️` warnings are appended AFTER streamed prose and are therefore
 * not reliably parseable.
 */
export function isTokenHeadroomReachedResult(res: unknown): boolean {
  if (!res || typeof res !== 'object') return false;
  const r = res as TripResultLike;
  if (r.tripReason === 'TOKEN_HEADROOM_REACHED') return true;
  return typeof r.text === 'string' && r.text.includes('TOKEN_HEADROOM_REACHED');
}

export function isBatchBudgetReachedResult(res: unknown): boolean {
  if (!res || typeof res !== 'object') return false;
  const r = res as TripResultLike;
  if (r.stopReason === 'batch-budget-reached') return true;
  if (r.tripReason === 'TOOL_BUDGET_REACHED' || r.tripReason === 'TOKEN_HEADROOM_REACHED') return true;
  return typeof r.text === 'string' && (
    r.text.includes('TOOL_BUDGET_REACHED') ||
    r.text.includes('TOKEN_HEADROOM_REACHED')
  );
}

export function emitLoopNotice(
  handler: StreamHandler,
  nodeId: string,
  kind: StreamLoopKind,
  exhausted: boolean
): void {
  const noticeStreamId = crypto.randomUUID() + '-loop-notice';
  handler.emitToken(nodeId, buildLoopNoticeText(kind, exhausted), noticeStreamId);
  handler.emitComplete(nodeId, 0, noticeStreamId);
}

export function emitBatchNotice(handler: StreamHandler, nodeId: string): void {
  const streamId = crypto.randomUUID() + '-batch-notice';
  handler.emitToken(nodeId, buildBatchNoticeText(), streamId);
  handler.emitComplete(nodeId, 0, streamId);
}

export function emitSynthesisNotice(handler: StreamHandler, nodeId: string): void {
  const streamId = crypto.randomUUID() + '-synthesis-notice';
  handler.emitToken(nodeId, buildFinalSynthesisNoticeText(), streamId);
  handler.emitComplete(nodeId, 0, streamId);
}

export function prepareNextBatchPrompt(
  sessionId: string | undefined,
  workspaceRoot: string | undefined,
  batchIndex: number,
  maxBatches: number,
  originalTask?: string
): { promptText: string; evidenceCount: number } {
  if (!sessionId) {
    return {
      promptText: buildBatchContinuationPrompt('', batchIndex, maxBatches, originalTask),
      evidenceCount: 0,
    };
  }
  const store = getOrCreateEvidenceStore(sessionId, workspaceRoot);
  const records = store.getEvidence();
  const summary = formatEvidenceList(records);
  return {
    promptText: buildBatchContinuationPrompt(summary, batchIndex, maxBatches, originalTask),
    evidenceCount: records.length,
  };
}

export function prepareFinalSynthesisPrompt(
  sessionId: string | undefined,
  workspaceRoot: string | undefined,
  originalTask?: string
): { promptText: string; evidenceCount: number } {
  if (!sessionId) {
    return {
      promptText: buildFinalSynthesisPrompt([], originalTask),
      evidenceCount: 0,
    };
  }
  const store = getOrCreateEvidenceStore(sessionId, workspaceRoot);
  const records = store.getEvidence();
  return {
    promptText: buildFinalSynthesisPrompt(records, originalTask),
    evidenceCount: records.length,
  };
}

export interface BatchStepResult {
  advanced: boolean;
  batchIndex: number;
  hasSynthesized: boolean;
  promptText: string;
  nextStreamId: string;
}

export function tryAdvanceBatchOrSynthesis<T>(
  res: T | undefined,
  state: {
    batchIndex: number;
    maxBatches: number;
    hasSynthesized: boolean;
    sessionId?: string;
    workspaceRoot?: string;
    originalTask?: string;
  },
  streamHandler: StreamHandler,
  nodeId: string,
  turnStart: number,
  streamId: string
): BatchStepResult | null {
  const isHeadroom = isTokenHeadroomReachedResult(res);
  if (!isHeadroom && isBatchBudgetReachedResult(res) && state.batchIndex < state.maxBatches) {
    const nextIdx = state.batchIndex + 1;
    streamHandler.emitComplete(nodeId, Date.now() - turnStart, streamId);
    emitBatchNotice(streamHandler, nodeId);
    const next = prepareNextBatchPrompt(state.sessionId, state.workspaceRoot, nextIdx, state.maxBatches, state.originalTask);
    return {
      advanced: true,
      batchIndex: nextIdx,
      hasSynthesized: state.hasSynthesized,
      promptText: next.promptText,
      nextStreamId: crypto.randomUUID(),
    };
  }
  if ((state.batchIndex > 0 || isBatchBudgetReachedResult(res) || isHeadroom) && !state.hasSynthesized) {
    streamHandler.emitComplete(nodeId, Date.now() - turnStart, streamId);
    emitSynthesisNotice(streamHandler, nodeId);
    const synth = prepareFinalSynthesisPrompt(state.sessionId, state.workspaceRoot, state.originalTask);
    return {
      advanced: true,
      batchIndex: state.batchIndex,
      hasSynthesized: true,
      promptText: synth.promptText,
      nextStreamId: crypto.randomUUID(),
    };
  }
  return null;
}

