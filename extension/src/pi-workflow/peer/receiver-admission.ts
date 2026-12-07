/**
 * Group C (design-c §7): the RECEIVER re-verifies its own status and the task scope inside Tick-1 of
 * `PeerBus.beginSend`. Synchronous, no LLM, no I/O besides the mtime-cached profile read. A rejection
 * carries both facts (status + scope) so the caller can pick its fallback in one round trip.
 * Role and workspace come from the registry, never from the message (SEC-08); reasons come from a
 * closed vocabulary and never contain peer content (BR-12).
 */
import type { AdmissionVerdict, RejectionPayload } from './models/admission.js';
import type { DelegationRequest } from './models/delegation-request.js';
import type { LoadedProfile, MatchResult } from './models/responsibility-profile.js';
import { bestRoleFor, matchTaskToProfile } from './responsibility-matcher.js';
import { profileKey } from './role-profiles.js';
import type { PeerRegistry } from './registry.js';

type ProfileLoader = (workspaceRoot: string, role: string) => LoadedProfile;

interface RejectCtx { m: MatchResult; p: LoadedProfile; key: string; message: string }

const ADMIT: AdmissionVerdict = { admit: true };

/** Closed-vocabulary reason for an out-of-scope rejection. */
export function scopeReason(m: MatchResult): string {
  if (m.reasonVerb && m.reasonObject) return `task needs ${m.reasonVerb} ${m.reasonObject}, which this role does not do`;
  if (m.executionRule) return 'task needs command execution, which this role does not do';
  return "task is outside this role's responsibility";
}

export class ReceiverAdmission {
  constructor(
    private readonly registry: PeerRegistry,
    private readonly profiles: ProfileLoader,
    private readonly queuedCount: (tabId: string) => number,
  ) {}

  /** Full check for kind `task` / `request`: scope always computed, status first. */
  evaluate(req: DelegationRequest): AdmissionVerdict {
    const id = this.registry.peekIdentity(req.toTabId);
    if (!id) return ADMIT;
    const key = profileKey(id);
    const profile = this.profiles(id.workspaceRoot, key);
    const match = matchTaskToProfile(req.message, profile, { lenient: id.spawnedByPeer });
    const busy = this.busyReason(req.toTabId);
    if (busy) return this.reject('PEER_012', busy.reason, { m: match, p: profile, key, message: req.message }, busy.busyForMs);
    if (match.verdict === 'out_of_scope') return this.reject('PEER_011', scopeReason(match), { m: match, p: profile, key, message: req.message });
    return ADMIT;
  }

  /** Status half only (non-ancestor `notify`): never PEER_011, no scope computation. */
  evaluateStatus(req: DelegationRequest): AdmissionVerdict {
    const busy = this.busyReason(req.toTabId);
    if (!busy) return ADMIT;
    return { admit: false, rejection: { code: 'PEER_012', reason: busy.reason, retryable: true, scopeVerdict: 'unknown', receiverStatus: 'busy', busyForMs: busy.busyForMs } };
  }

  private busyReason(tabId: string): { reason: string; busyForMs: number } | undefined {
    const state = this.registry.peekState(tabId);
    if (!state) return undefined;
    const queued = this.queuedCount(tabId) > 0;
    if (state.status !== 'busy' && !queued) return undefined;
    const reason = state.reasons.includes('user-turn') ? 'receiver busy (user turn)'
      : state.status === 'busy' ? 'receiver busy (peer turn)' : 'receiver has a queued task';
    return { reason, busyForMs: Math.round(state.busyForMs) };
  }

  private reject(code: 'PEER_011' | 'PEER_012', reason: string, ctx: RejectCtx, busyForMs?: number): AdmissionVerdict {
    const { m, p, key, message } = ctx;
    const outOfScope = m.verdict === 'out_of_scope';
    const rejection: RejectionPayload = {
      code, reason, retryable: code === 'PEER_012', scopeVerdict: m.verdict, summary: p.summary,
      ...(code === 'PEER_012' ? { receiverStatus: 'busy' as const, busyForMs: busyForMs ?? 0 } : {}),
      ...(outOfScope ? { suggestedRole: bestRoleFor(message, [key]) } : {}),
    };
    return { admit: false, rejection };
  }
}

