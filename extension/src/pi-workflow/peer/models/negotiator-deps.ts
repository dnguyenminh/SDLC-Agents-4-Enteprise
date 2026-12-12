/**
 * Group C: dependency and loop-state shapes shared by the negotiator files (DTOs only).
 */
import type { PeerBus } from '../bus.js';
import type { RequestSender } from '../bus-request.js';
import type { SpawnParallelFn } from '../helper-spawner.js';
import type { BriefLlm } from '../subagent-prompt.js';
import type { PeerTabManager } from '../tab-types.js';
import type { PeerErrorEnvelope } from '../types.js';
import type { RejectionPayload } from './admission.js';
import type { DelegationRequest } from './delegation-request.js';
import type { DelegationResolution, NegotiationContext } from './resolution.js';
import type { LoadedProfile } from './responsibility-profile.js';

export type ProfileLoader = (workspaceRoot: string, role: string) => LoadedProfile;

/** What a session passes to `createNegotiator`. `registry` and `tasks` are read from `bus.deps`. */
export interface NegotiatorDeps {
  bus: PeerBus;
  tabManager?: PeerTabManager;
  llm?: BriefLlm;
  /** Test seam; defaults to `executeSpawnParallel`. */
  spawnParallel?: SpawnParallelFn;
  /** Test seam; defaults to `loadResponsibilityProfile`. */
  profiles?: ProfileLoader;
}

/** NegotiatorDeps with every seam resolved. */
export interface ResolvedDeps {
  bus: PeerBus;
  tabManager?: PeerTabManager;
  llm?: BriefLlm;
  spawnParallel: SpawnParallelFn;
  profiles: ProfileLoader;
  send: RequestSender;
}

/** Mutable state of one ladder run. */
export interface LoopState {
  retriesUsed: number;
  attempts: number;
  waitedMs: number;
  receiverGone: boolean;
  helperFailed: boolean;
  reasons: string[];
}

/** Everything a ladder iteration needs. */
export interface PlanContext {
  deps: ResolvedDeps;
  ctx: NegotiationContext;
  req: DelegationRequest;
  rej: RejectionPayload;
  loop: LoopState;
  receiverIsAncestor: boolean;
}

export type NegotiateFn = (ctx: NegotiationContext, params: unknown) => Promise<DelegationResolution | PeerErrorEnvelope>;
