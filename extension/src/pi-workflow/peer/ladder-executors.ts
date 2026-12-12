/**
 * Group C (design-c §8.3, §8.4, §8.6): thin executors of the ladder steps and the result shapers.
 * Each executor orchestrates named sub-functions; none holds edge state of its own (wait-graph.ts does).
 */
import { logger } from '../../logger.js';
import { NEGOTIATION_SELF_TASK_ECHO } from './negotiation-constants.js';
import { releaseHelper } from './negotiation-state.js';
import { spawnHelper, type HelperOutcome } from './helper-spawner.js';
import { receiverGonePromise } from './wait-graph.js';
import { ABORTED, raceAbort } from './send-abort.js';
import { bestRoleFor } from './responsibility-matcher.js';
import { profileKey } from './role-profiles.js';
import { ROLE_KEYWORDS } from './models/role-keywords.js';
import { needsExecution } from './task-normalizer.js';
import type { DelegationResolution, SleepOutcome } from './models/resolution.js';
import type { PlanContext } from './models/negotiator-deps.js';
import type { RejectionPayload } from './models/admission.js';
import type { Plan } from './ladder-state.js';

const REASON_MAX = 100;

/** `self`: the caller does the work now. */
export function shapeSelf(rej: RejectionPayload, task: string): DelegationResolution {
  const echo = task.replace(/\s+/g, ' ').slice(0, NEGOTIATION_SELF_TASK_ECHO);
  return { resolution: 'self', rejected: rej, instruction: `Do this yourself now: ${echo}. Do not ask the user.` };
}

/** `unresolved`: nothing was possible; the caller reports the item as unverified. */
export function shapeUnresolved(reasons: string[], rej?: RejectionPayload): DelegationResolution {
  const list = reasons.length > 0 ? reasons : ['no option available'];
  const first = list[list.length - 1].slice(0, REASON_MAX);
  return {
    resolution: 'unresolved',
    ...(rej ? { rejected: rej } : {}),
    error: { code: 'PEER_013', message: `Request could not be delegated (${list.join('; ')}).`, details: { reasons: list } },
    instruction: `Continue your task. List this item under 'unverified (could not delegate: ${first})'. Do not ask the user.`,
  };
}

/** Jittered delay: nominal * (0.8 + 0.4 * random()). */
export function jitter(nominalMs: number, random: () => number): number {
  return Math.round(nominalMs * (0.8 + 0.4 * random()));
}

/** `wait`: sleeps the jittered delay; edge and listeners are released in ONE finally. */
export async function execWait(pc: PlanContext, plan: Plan, nominalMs: number): Promise<SleepOutcome> {
  const { bus } = pc.deps;
  const ms = jitter(nominalMs, pc.ctx.random);
  const gone = receiverGonePromise(bus, pc.req.toTabId);
  try {
    const outcome = await pc.ctx.sleep(ms, { signal: pc.ctx.signal, until: gone.promise });
    pc.loop.waitedMs += ms;
    return bus.isDisposed() ? 'aborted' : outcome;
  } finally {
    gone.dispose();
    plan.removeEdge?.();
  }
}

/** Helper role: never the rejecting role or the caller; never a non-executing role for an execution task. */
export function chooseHelper(pc: PlanContext): { role: string; readOnly: boolean } {
  const { registry } = pc.deps.bus.deps;
  const exclude = [pc.req.toTabId, pc.ctx.callerTabId].map((t) => registry.peekIdentity(t)).filter((i) => !!i).map((i) => profileKey(i!));
  const role = bestRoleFor(pc.req.message, exclude);
  const wantsExec = needsExecution(pc.req.message);
  return { role, readOnly: !wantsExec || ROLE_KEYWORDS[role]?.cannotExecute === true };
}

/** Maps a failed helper outcome to the reason list of the ladder. */
export function noteHelperFailure(pc: PlanContext, reason: string): void {
  pc.loop.helperFailed = true;
  pc.loop.reasons.push(reason);
}

/** `spawn`: one headless helper, raced against the caller's abort; the slot is released in `finally`. */
export async function execSpawn(pc: PlanContext): Promise<{ role: string; outcome: HelperOutcome | typeof ABORTED }> {
  const { role, readOnly } = chooseHelper(pc);
  if (!readOnly) logger.info('peer helper spawned read-write', { caller: pc.ctx.callerTabId, helperRole: role });
  try {
    const outcome = await raceAbort(pc.ctx.signal, () => spawnHelper(pc.deps, pc.ctx.callerTabId, role, pc.req.message, readOnly), 'helper');
    return { role, outcome };
  } finally {
    releaseHelper(pc.ctx.callerTabId);
  }
}
