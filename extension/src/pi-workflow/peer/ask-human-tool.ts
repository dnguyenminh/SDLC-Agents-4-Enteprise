/**
 * SA4E-445 (12-Factor F7) — `ask_human`: a MODEL-INITIATED human contact.
 *
 * A worker/coordinator can ASK the human a structured question via a tool call
 * (question + context + urgency + choices) instead of guessing. The turn ends
 * with `waiting_for_human`; the human's answer arrives as a peer message and
 * the agent continues. The question is surfaced on the UI via `peer:progress`.
 */
import { Type } from 'typebox';
import { randomUUID } from 'node:crypto';
import { textResult } from './tool-results.js';
import type { PeerToolDefinition } from './peer-tools-shared.js';
import type { PeerBus } from './bus.js';
import { recordHumanQuestionAsked } from '../session-host/thread-state-ledger.js';

/** The structured question payload (the model's intent). */
interface AskHumanParams {
  question: string;
  context?: string;
  urgency?: 'low' | 'medium' | 'high';
  choices?: string[];
}

export function buildAskHumanTool(callerTabId: string, bus: PeerBus): PeerToolDefinition {
  return {
    name: 'ask_human',
    label: 'Ask human',
    description:
      'Ask the human a STRUCTURED question (question + context + urgency + choices). ' +
      'Use this when you need a decision you cannot infer — the turn ends and the human reply arrives as a peer message.',
    parameters: Type.Object({
      question: Type.String({ description: 'The question to ask.' }),
      context: Type.Optional(Type.String({ description: 'Why you are asking (evidence so far).' })),
      urgency: Type.Optional(Type.Union([Type.Literal('low'), Type.Literal('medium'), Type.Literal('high')])),
      choices: Type.Optional(Type.Array(Type.String(), { description: 'Suggested answers (optional).' })),
    }),
    promptSnippet: 'Ask the human a structured question',
    promptGuidelines: ['Use ONCE when you need a human decision; do NOT guess. The turn ends — the answer arrives as a peer message.'],
    execute: async (_id: string, params: unknown) => executeAskHuman(callerTabId, bus, params),
  };
}

/** The ask_human handler — surface the question, fold it into the thread, park the turn. */
async function executeAskHuman(callerTabId: string, bus: PeerBus, params: unknown): Promise<unknown> {
  const p = (params ?? {}) as Partial<AskHumanParams>;
  const question = String(p.question ?? '').trim();
  if (!question) return textResult({ error: { code: 'PEER_010', message: 'ask_human requires a non-empty question.' } });
  const urgency = p.urgency === 'low' || p.urgency === 'high' ? p.urgency : 'medium';
  const questionId = `hq-${randomUUID()}`;
  // SA4E-411 P0-2: the parked question is EXECUTION STATE — it survives a
  // reload through the ThreadState checkpoint (otherwise "waiting for the
  // human" is lost and the resume has no idea a question was ever asked).
  try {
    recordHumanQuestionAsked(callerTabId, { questionId, question, urgency, askedAt: Date.now() });
  } catch { /* the fold must never break the tool */ }
  const payload = {
    status: 'waiting_for_human', questionId, question,
    context: p.context, urgency, choices: p.choices ?? [],
  };
  try {
    bus.emit('peer:progress', { tabId: callerTabId, message: `[HUMAN INPUT REQUESTED] ${question}` });
  } catch { /* notification must never break the tool */ }
  return textResult(payload);
}