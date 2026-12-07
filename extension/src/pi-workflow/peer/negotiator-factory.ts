/**
 * Group C (design-c §7.1, §8.5): builds the negotiator PER SESSION (from `wirePeerSession`), never at runtime
 * init: the tab manager is injected later and the BriefLlm exists only per session. `registry` and `tasks`
 * come from `bus.deps`, so a harness bus carries its own and never binds to the singleton runtime.
 */
import { createRequestSender } from './bus-request.js';
import { createNegotiateFn } from './delegation-negotiator.js';
import type { NegotiateFn, NegotiatorDeps } from './models/negotiator-deps.js';
import { ensureCleanupListener } from './negotiation-state.js';
import { ReceiverAdmission } from './receiver-admission.js';
import { loadResponsibilityProfile } from './role-profiles.js';
import { executeSpawnParallel } from './tab-tools.js';

export function createNegotiator(deps: NegotiatorDeps): NegotiateFn {
  const { bus } = deps;
  ensureCleanupListener(bus);
  const profiles = deps.profiles ?? loadResponsibilityProfile;
  const admission = new ReceiverAdmission(bus.deps.registry, profiles, (tabId) => bus.queuedCount(tabId));
  return createNegotiateFn({
    bus, tabManager: deps.tabManager, llm: deps.llm, profiles,
    spawnParallel: deps.spawnParallel ?? executeSpawnParallel,
    send: createRequestSender(bus, admission),
  });
}
