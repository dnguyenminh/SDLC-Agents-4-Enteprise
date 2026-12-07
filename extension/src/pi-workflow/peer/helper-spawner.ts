/**
 * Group C (design-c §8.6): spawns ONE headless helper through `executeSpawnParallel` and maps its
 * `textResult`-shaped value (`{content, details}`) to a plain outcome. Only `details` is parsed (zod).
 * The helper output is already framed by wrapPeerReply: it is truncated with `truncateFramedReply`
 * and never wrapped again. No `timeoutMs` and no `skipPersona` (the per-worker timeout was removed on purpose).
 */
import { z } from 'zod';
import { logger } from '../../logger.js';
import { truncateFramedReply } from './envelope.js';
import { NEGOTIATION_HELPER_REPLY_CAP } from './negotiation-constants.js';
import type { BriefLlm } from './subagent-prompt.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';

/** Mirrors `ParallelWorkerResult` (types.ts). Strict: unknown keys are a contract change. */
export const HelperWorkerResultSchema = z.strictObject({
  workerId: z.string(),
  role: z.string(),
  title: z.string().optional(),
  status: z.enum(['fulfilled', 'rejected', 'running', 'skipped']),
  output: z.string(),
  error: z.string().optional(),
  evidenceIds: z.array(z.string()).default([]),
});

/** `details` of the executeSpawnParallel result: an error envelope OR the results list. */
export const HelperSpawnDetailsSchema = z.union([
  z.object({ error: z.object({ code: z.string(), message: z.string() }) }),
  z.object({ results: z.array(HelperWorkerResultSchema).min(1) }),
]);

export type HelperOutcome = { ok: true; output: string } | { ok: false; reason: string };

/** Signature of `executeSpawnParallel` (injectable for tests). */
export type SpawnParallelFn = (callerTabId: string, bus: PeerBus, params: unknown, tabManager?: PeerTabManager, llm?: BriefLlm) => Promise<unknown>;

export interface HelperSpawnDeps {
  bus: PeerBus;
  tabManager?: PeerTabManager;
  llm?: BriefLlm;
  spawnParallel: SpawnParallelFn;
}

/** Maps the raw `executeSpawnParallel` value to an outcome with the fixed reasons of design 8.6. */
export function mapSpawnResult(raw: unknown): HelperOutcome {
  const parsed = HelperSpawnDetailsSchema.safeParse((raw as { details?: unknown } | undefined)?.details);
  if (!parsed.success) return { ok: false, reason: 'helper result unreadable' };
  if ('error' in parsed.data) return { ok: false, reason: `helper refused (${parsed.data.error.code})` };
  const first = parsed.data.results[0];
  // SA4E-445 fix #7: 'skipped' = the scope is owned by another live agent.
  if (first.status === 'skipped') return { ok: false, reason: 'helper skipped — scope already owned' };
  if (first.status === 'running') return { ok: false, reason: 'helper still running' };
  if (first.status === 'rejected') return { ok: false, reason: 'helper rejected' };
  return { ok: true, output: truncateFramedReply(first.output, NEGOTIATION_HELPER_REPLY_CAP) };
}

/** Spawns one headless helper. Never throws: a thrown error becomes `helper failed`. */
export async function spawnHelper(deps: HelperSpawnDeps, callerTabId: string, role: string, task: string, readOnly: boolean): Promise<HelperOutcome> {
  const params = { workers: [{ role, task, title: `helper:${role}`, headless: true, readOnly }] };
  try {
    return mapSpawnResult(await deps.spawnParallel(callerTabId, deps.bus, params, deps.tabManager, deps.llm));
  } catch (err) {
    logger.warn('peer helper spawn failed', { callerTabId, role, code: (err as { code?: string }).code });
    return { ok: false, reason: 'helper failed' };
  }
}
