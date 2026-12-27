/** SA4E-459 real-LLM evidence — shared types of the LM Studio harness (models kept apart from logic). */

/** One recorded LLM call. */
export interface LlmCall {
  model: string;
  latencyMs: number;
  tokensUsed: number | null;
  prompt: Array<{ role: string; content: string; images?: string[] }>;
  reply: string;
}

/** Outcome of one run of a scenario: every check must be true for `pass`. */
export interface RunResult {
  run: number;
  pass: boolean;
  checks: Record<string, boolean>;
  detail: unknown;
  error?: string;
  llmCalls: LlmCall[];
  totalMs: number;
}

/** A scenario repeated N times with the honest pass rate. */
export interface ScenarioReport {
  scenario: string;
  model: string;
  baseUrlHost: string;
  runs: number;
  passed: number;
  passRate: number;
  results: RunResult[];
}

/** One run: returns the boolean checks plus free-form detail (audit rows, citations, ...). */
export type ScenarioStep = (run: number, calls: LlmCall[]) => Promise<{ checks: Record<string, boolean>; detail: unknown }>;

/** Raised when LM Studio stops answering: the run stops instead of recording invented output. */
export class LmUnreachableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LmUnreachableError';
  }
}
