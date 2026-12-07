/**
 * SA4E-369/445 — the peer REGISTRY identity wiring: bootstrap registration,
 * the identity-stomp guard, tab renames and model-derived capabilities.
 * Every step is fail-safe: a registry error never breaks the tab flow.
 */
import { ensurePeerRuntimeForTab, peekPeerRuntime } from './runtime.js';
import { capabilitiesForModel, mergeCapabilities, VISION_CAPABILITY } from './model-capabilities.js';
import type { PeerRegistryEntry, PeerRegistryRegistration } from './types.js';

/** Registration meta for a tab with no session host yet — upgraded on first
 * real host creation (peer-approval.ts ensurePeerIdentity, I-1 idempotent). */
export function bootstrapMeta(tabId: string, name: string, workspaceRoot: string | undefined): PeerRegistryRegistration & { tabId: string } {
  return {
    tabId,
    workspaceRoot: workspaceRoot ?? '',
    providerId: '',
    configuredModelId: '',
    activeAgentId: '',
    agentName: name,
    role: '',
    capabilities: [],
    model: 'auto',
    status: 'idle',
  };
}

/** (1) tab-opened/switch → peer runtime ensured + registry identity registered (I-1).
 * Identity-stomp guard (manual UAT round-5: peer_list showed agentName = raw
 * tabId UUIDs — "không thể hiểu được, nó là tab nào"): a NAMELESS bootstrap
 * (tab:switch re-ensure) must never overwrite an identity that already
 * carries a real name (tab display name from onTabCreated, or agent metadata
 * from host creation). A NAMED registration still upgrades a UUID fallback. */
export function registerPeerTabIdentity(tabId: string, workspaceRoot?: string, agentName?: string): void {
  if (!tabId || tabId === 'default') return;
  try {
    const existing = peekPeerRuntime()?.registry.getEntry(tabId);
    if (existing) {
      upgradeExistingIdentity(tabId, existing, workspaceRoot, agentName);
      return;
    }
    ensurePeerRuntimeForTab(bootstrapMeta(tabId, agentName ?? tabId, workspaceRoot));
  } catch { /* registration must never break tab creation */ }
}

/** Upgrade path — a NAMELESS bootstrap must never stomp a real identity. */
function upgradeExistingIdentity(
  tabId: string,
  existing: PeerRegistryEntry,
  workspaceRoot: string | undefined,
  agentName: string | undefined,
): void {
  const incoming = (agentName ?? '').trim();
  if (!(incoming && incoming !== tabId && isPlaceholderIdentity(existing, tabId))) return;
  // Preserve a non-empty existing root — an upgrade triggered by a
  // name-only sync (no root in scope) must not blank the session key.
  ensurePeerRuntimeForTab(bootstrapMeta(tabId, incoming, workspaceRoot || existing.workspaceRoot || undefined));
}

/**
 * Upgradable placeholder identities: the raw tabId fallback (nameless
 * tab:switch bootstrap) and the agent-less 'Chat' placeholder stamped
 * by ensurePeerIdentity when a host was created without an agent.
 * A REAL identity (selected agent metadata) is never touched.
 */
function isPlaceholderIdentity(existing: PeerRegistryEntry, tabId: string): boolean {
  return existing.agentName === tabId || (existing.agentName === 'Chat' && !existing.activeAgentId);
}

/** (1b) tab-renamed → the registry identity follows the display name. Tabs
 * with a selected agent keep the AGENT name as their peer identity (UG §2.3);
 * agent-less tabs ARE their display name. */
export function renamePeerTabIdentity(tabId: string, name: string): void {
  if (!tabId || tabId === 'default') return;
  const trimmed = (name ?? '').trim();
  if (!trimmed) return;
  try {
    const rt = peekPeerRuntime();
    if (!rt) return;
    const existing = rt.registry.getEntry(tabId);
    if (!existing || existing.activeAgentId) return; // absent or agent-driven identity
    rt.registry.register(tabId, { ...existing, agentName: trimmed.substring(0, 30) });
  } catch { /* rename must never break the tab flow */ }
}

/**
 * SA4E-391: update a tab's advertised MODEL + model-derived capabilities the
 * moment the user picks a model — so a tab becomes "vision" in peer_list
 * immediately, WITHOUT having to run a turn first. Model-derived tags
 * (e.g. 'vision') are recomputed from the new model id and merged with the
 * agent-declared (non-model) tags already on the entry. No-op if the tab has
 * no registry entry yet (a brand-new tab registers on create/switch/restore).
 */
export function updatePeerTabModel(tabId: string, modelId: string): void {
  if (!tabId || tabId === 'default' || !modelId) return;
  try {
    const rt = peekPeerRuntime();
    if (!rt) return;
    const existing = rt.registry.getEntry(tabId);
    if (!existing) return;
    const modelTags = capabilitiesForModel(modelId);
    // Keep the agent-declared tags (those NOT produced by the model detector),
    // then merge the freshly computed model tags for the new model.
    const agentTags = existing.capabilities.filter((c) => !capabilitiesForModel(modelId).includes(c) && c !== VISION_CAPABILITY);
    rt.registry.register(tabId, {
      ...existing,
      model: modelId,
      configuredModelId: modelId,
      capabilities: mergeCapabilities(agentTags, modelTags),
    });
  } catch { /* model update must never break the model picker */ }
}
