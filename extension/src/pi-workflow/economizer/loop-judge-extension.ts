/**
 * Loop-judge extension (SA4E-445 B1).
 *
 * A hidden inline Pi extension that watches one trajectory for an UNPRODUCTIVE
 * LOOP and redirects it — never stops it.
 *
 * The cascade is TokenEconomizer's, ported verbatim in spirit:
 *   1. fold every completed tool call into the spiral signals (cheap);
 *   2. run the FREE gate — is this trace worth a paid look at all?;
 *   3. only then call the paid judge, at most ONCE per turn;
 *   4. the first stuck verdict produces ONE redirect, delivered as a steer so
 *      the agent reads it immediately;
 *   5. every later turn gets a fresh segment — the agent gets a fair window to
 *      recover.
 *
 * Two invariants are enforced in code, not in prose:
 *   * the guard NEVER stops a turn — the worst outcome is a redirect;
 *   * the judge is NEVER called twice in one turn — a guard that taxes every
 *     step would cost more than the loop it prevents.
 */
import type { ExtensionAPI, InlineExtension } from '@earendil-works/pi-coding-agent';
import { logger } from '../../logger.js';
import { assessAbort, scaledThresholds } from './loop-rules.js';
import { llmNudgeWriter, llmStuckJudge } from './judge.js';
import { EnvelopeTracker, writeEnvelope } from './envelope.js';
import { CostLedger } from './ledger.js';
import { LoopGuard } from './loop-guard.js';
import type { JudgeRunner } from './models.js';

export const LOOP_JUDGE_EXTENSION_NAME = 'sa4e-loop-judge';

/** The custom-message type the redirect is delivered under. */
export const LOOP_REDIRECT_MESSAGE_TYPE = 'sdlc-loop-redirect';

/** Options of the loop-judge extension. */
export interface LoopJudgeExtensionOptions {
  workspaceRoot: string;
  sessionId: string;
  role?: string;
  /** The paid judge. When absent the guard uses its FREE heuristic path only. */
  judgeRunner?: JudgeRunner;
  /** The paid redirect writer. When absent the FREE redirect template is used. */
  nudgeRunner?: JudgeRunner;
  /** Aggressiveness preset: conservative | default | aggressive. */
  level?: string;
  /** The session's tool-call cap, so the hard backstop stays reachable. */
  maxTurns?: number;
  /** Set false to disable the guard entirely for this session. */
  enabled?: boolean;
}

/** Evaluates the guard after one tool call and returns a redirect, if any. */
async function evaluate(guard: LoopGuard, ledger: CostLedger): Promise<string | undefined> {
  if (!guard.canRedirect) return undefined;
  const thresholds = guard.thresholds;
  const assessment = await assessAbort(
    guard.state,
    guard.envelopeTurns,
    (digest) => consultJudge(guard, digest, ledger),
    thresholds,
  );
  if (!assessment.abort) return undefined;
  return buildRedirect(guard, ledger);
}

/** Calls the paid judge (at most once per turn) and charges it to the ledger. */
async function consultJudge(
  guard: LoopGuard,
  digest: string,
  ledger: CostLedger,
): Promise<{ stuck: boolean | null; confidence: number; reason: string }> {
  const runner = guard.options.judgeRunner;
  if (!runner || !guard.judgeAvailable) return { stuck: null, confidence: 0, reason: 'judge-unavailable' };
  guard.markJudgeUsed();
  const verdict = await llmStuckJudge(digest, runner);
  charge(ledger, guard.options, 'loop-judge', verdict.tokens);
  return verdict;
}

/** Builds the redirect text (paid writer when available, free template otherwise). */
async function buildRedirect(guard: LoopGuard, ledger: CostLedger): Promise<string> {
  const writer = guard.options.nudgeRunner;
  if (writer) {
    const written = await llmNudgeWriter(guard.state.recentDigest(24, guard.envelopeTurns), writer);
    charge(ledger, guard.options, 'loop-redirect-writer', written.tokens);
    if (written.text) return written.text;
  }
  return guard.freeRedirect();
}

/** The identity a ledger row is charged under. */
interface ChargeContext {
  sessionId: string;
  role?: string;
}

/** Charges a mechanism's overhead to the workspace ledger. */
function charge(
  ledger: CostLedger,
  opts: ChargeContext,
  mechanism: string,
  tokens: number,
): void {
  if (!tokens) return;
  ledger.record({
    sessionId: opts.sessionId,
    role: opts.role || 'unknown',
    model: 'economizer',
    kind: 'overhead',
    mechanism,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: tokens, usd: 0 },
    // The runner already priced this call in effective tokens — charging the
    // computed cost keeps the ledger from pricing the same tokens twice.
    effectiveOverride: tokens,
  });
}

/** The text of a tool result. */
function resultText(content: ReadonlyArray<{ type?: string; text?: string }> | undefined): string {
  return (content ?? [])
    .filter((c): c is { type: 'text'; text: string } => c?.type === 'text')
    .map((c) => c.text)
    .join('\n');
}

/** Folds one tool result into the signals and redirects if the guard says so. */
async function handleToolResult(
  pi: ExtensionAPI,
  guard: LoopGuard,
  ledger: CostLedger,
  event: { toolName: string; input?: Record<string, unknown>; content?: ReadonlyArray<{ type?: string; text?: string }>; isError?: boolean },
): Promise<void> {
  const text = resultText(event.content);
  guard.observe(event.toolName, event.input ?? {}, text, event.isError === true);
  const redirect = await evaluate(guard, ledger);
  if (!redirect) return;
  guard.markRedirectSent();
  pi.sendMessage(
    { customType: LOOP_REDIRECT_MESSAGE_TYPE, content: redirect, display: true },
    { deliverAs: 'steer' },
  );
}

/** Wires the loop-judge handlers onto the Pi extension API. */
function registerLoopJudge(pi: ExtensionAPI, opts: LoopJudgeExtensionOptions): void {
  const envelope = new EnvelopeTracker({ level: opts.level ?? 'default' });
  const guard = new LoopGuard(opts, envelope);
  const ledger = new CostLedger(opts.workspaceRoot);
  pi.on('agent_start', () => { guard.reset(); });
  pi.on('tool_result', async (event) => {
    if (opts.enabled === false) return undefined;
    try {
      await handleToolResult(pi, guard, ledger, event);
    } catch (err) {
      logger.warn('ECONOMIZER_LOOP_JUDGE_FAILED', { error: err instanceof Error ? err.message : String(err) });
    }
    return undefined;
  });
  pi.on('agent_end', () => {
    envelope.update(guard.state.turns, guard.state.errorOutputs === 0);
    writeEnvelope(opts.workspaceRoot, envelope);
    ledger.flush();
  });
}

/** Builds the hidden loop-judge extension. */
export function createLoopJudgeExtension(opts: LoopJudgeExtensionOptions): InlineExtension {
  return {
    name: LOOP_JUDGE_EXTENSION_NAME,
    hidden: true,
    factory: (pi) => registerLoopJudge(pi, opts),
  };
}

export { scaledThresholds };
