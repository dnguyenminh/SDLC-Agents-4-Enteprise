/**
 * Cost-ledger extension (SA4E-445 B0).
 *
 * A hidden inline Pi extension that measures what the session actually spends.
 *
 * The seam is `message_end`, NOT `context`: `message_end` fires once per
 * assistant message — one provider call — and carries the provider's own
 * `usage` block (input / output / cacheRead / cacheWrite / cost). The
 * `context` event would be wrong twice over: it repeats the same assistant
 * message on every request (double counting), and our own eviction hook zeroes
 * the usage of cloned messages (losing the cost). `message_end` is observed
 * before any of that can happen.
 *
 * The ledger is the measurement the other three mechanisms are judged against:
 * without it, "the economizer saved money" is an assertion rather than a
 * number. The mechanism OVERHEAD (judge calls, redirect writers) is charged to
 * the SAME ledger, so the cost of the guard is amortized into the honest cost
 * of the work it protects.
 */
import type { ExtensionAPI, InlineExtension } from '@earendil-works/pi-coding-agent';
import { logger } from '../../logger.js';
import { CostLedger } from './ledger.js';
import { extractUsage, type AssistantMessageLike } from './usage-capture.js';
import type { LiveCostRates } from './pricing.js';

export const COST_LEDGER_EXTENSION_NAME = 'sa4e-cost-ledger';

/** Options of the cost-ledger extension. */
export interface CostLedgerExtensionOptions {
  workspaceRoot: string;
  /** Chat tab id — the owning session identity (SA4E-445 key rule). */
  sessionId: string;
  /** Agent role, recorded per row so a peer worker can be told apart. */
  role?: string;
}

/** Reads the live per-token price table of the model a session is running. */
function liveCostOf(model: unknown): LiveCostRates | undefined {
  const cost = (model as { cost?: LiveCostRates } | undefined)?.cost;
  if (!cost || !(cost.input > 0)) return undefined;
  return cost;
}

/** Records one assistant message in the ledger. */
function recordMessage(
  ledger: CostLedger,
  opts: CostLedgerExtensionOptions,
  message: AssistantMessageLike,
  model: unknown,
): void {
  const usage = extractUsage(message);
  if (!usage) return;
  ledger.record({
    sessionId: opts.sessionId,
    role: opts.role || 'unknown',
    model: message.model || 'unknown',
    kind: 'exec',
    mechanism: 'exec',
    usage,
    liveCost: liveCostOf(model),
  });
}

/** Wires the cost-ledger handlers onto the Pi extension API. */
function registerCostLedger(pi: ExtensionAPI, opts: CostLedgerExtensionOptions): void {
  const ledger = new CostLedger(opts.workspaceRoot);
  pi.on('message_end', (event, ctx) => {
    try {
      recordMessage(ledger, opts, event.message as unknown as AssistantMessageLike, ctx?.model);
    } catch (err) {
      logger.warn('ECONOMIZER_LEDGER_CAPTURE_FAILED', { error: err instanceof Error ? err.message : String(err) });
    }
    return undefined;
  });
  pi.on('agent_end', () => { ledger.flush(); });
  pi.on('session_shutdown', () => { ledger.flush(); });
}

/** Builds the hidden cost-ledger extension. */
export function createCostLedgerExtension(opts: CostLedgerExtensionOptions): InlineExtension {
  return {
    name: COST_LEDGER_EXTENSION_NAME,
    hidden: true,
    factory: (pi) => registerCostLedger(pi, opts),
  };
}
