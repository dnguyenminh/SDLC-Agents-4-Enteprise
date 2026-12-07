import type { ThreadState } from '../session-host/thread-state.js';

export interface PipelineState {
  ticketKey: string;
  threadId: string;
  currentPhase: string;
  /**
   * SA4E-445 Vòng 6 (Trụ cột 3): TRUE when the user ran an EXPLICIT SDLC
   * ticket command (`SA4E-445 requirements`) — a phase-scoped coordinator keeps
   * the FULL prompt + the FULL project context. The plain-chat path NEVER sets
   * it: the chat state's `currentPhase` is only the DEFAULT 'requirements',
   * not an explicit phase.
   */
  phaseScoped?: boolean;
  pipelineStatus?: string;
  chatHistory?: Array<{ role: string; content: string }>;
  agentOutputs?: Record<string, unknown>;
  errors?: Array<{ code: string; message: string }>;
  /**
   * SA4E-411 (12-Factor P0-1): the in-flight thread state (pending
   * approvals, waiting workers, parked human questions). It is folded into
   * the checkpoint so a reload restores the gates instead of dropping them.
   */
  threadState?: ThreadState;
  [key: string]: unknown;
}

export interface PiInternalState extends PipelineState {
  piSessionId: string;
  currentAgentId: string | null;
  toolCallCount: number;
}

export interface PiWorkflowState {
  piSessionId: string;
  currentAgentId: string;
  toolCallCount: number;
}
