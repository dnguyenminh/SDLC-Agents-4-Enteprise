/**
 * Group C: single reset for ALL module-private negotiation state (wait graph, helper counters,
 * warn-once sets, profile cache). Every Group C test file calls it in `beforeEach`.
 */
import { resetNegotiationCounters } from './negotiation-state.js';
import { clearProfileCache } from './role-profiles.js';
import { resetWaitGraph } from './wait-graph.js';

export function __resetNegotiationStateForTests(): void {
  resetWaitGraph();
  resetNegotiationCounters();
  clearProfileCache();
}
