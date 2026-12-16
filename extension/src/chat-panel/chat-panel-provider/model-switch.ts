/**
 * SA4E-454 dot 8.3 Muc 4 — the REAL provider/profile switch of an EXPLICIT
 * chat:setModel pick. Selecting a model used to change ONLY the model id —
 * the provider stayed on the old profile, the turn config cache stayed stale
 * and the cached SessionHost kept the OLD provider/baseUrl/key.
 *
 * Contract (explicit:true picks only):
 *  - `profileId` → ProviderConfigService.setActiveProfile + the flat sync
 *    (provider/model/baseUrl + the profile-key copy) via syncFlatFromProfile;
 *  - the CHosen model ALWAYS wins over the profile's saved model (a reload
 *    must not snap back to the old model);
 *  - invalidateProviderTurnConfigCache() ALWAYS;
 *  - engine.setLlmProvider + evictSessionHost ONLY when the provider/profile
 *    REALLY changed (picking another model inside the active profile must not
 *    evict the host for nothing); the active tab is guarded against ""/default.
 */
import * as vscode from "vscode";
import type { PiWorkflowAdapter } from "../../pi-workflow";
import { createLlmProvider } from "../../mcp/providers";
import { ProviderConfigService } from "../../services/ProviderConfigService";
import { invalidateProviderTurnConfigCache } from "../../pi-workflow/pi-provider-config-bridge";
import { evictSessionHost, getSessionHost } from "../../pi-workflow/session-host/registry";
import { getSetting } from "../../config/settings-migration";
// SA4E-454 dot 8.3.2: mirror a workspace override so the switch actually sticks.
import { writeLlmSetting } from "../../config/write-llm-setting";
import { syncFlatFromProfile } from "../../panels/settings/settings-provider-sync";
// SA4E-454 dot 8.4.1 Muc 3: stale gateway capture + window probe must not
// survive a model/provider/profile switch (13/13 subagents stayed on the OLD model).
import { resetSessionHostGatewayContext, getSessionHostGatewayContext, setSessionHostGatewayContext } from "../../pi-workflow/peer/session-gateway";
import { probeStateOf, resetContextProbeState } from "../../pi-workflow/pi-adapter-context-probe";

const ACTIVE_KEY = "sdlcAgents.llm.activeProfileId";

export interface ModelSwitchMsg {
  model: string;
  providerId?: string;
  profileId?: string;
}

export interface ModelSwitchDeps {
  getEngine: () => PiWorkflowAdapter;
  secrets?: vscode.SecretStorage;
  globalState?: vscode.Memento;
  workspaceRoot: string;
  /** sendCombinedStatus + the model list refresh after a switch. */
  refresh: () => void;
}

/** The profileId branch: activate + flat-sync (returns the active profile row or null). */
async function switchToProfile(msg: ModelSwitchMsg, deps: ModelSwitchDeps) {
  // setActiveProfile/getProfileById never touch the secrets — the cast is safe.
  const svc = new ProviderConfigService(deps.secrets as vscode.SecretStorage, deps.globalState);
  const res = await svc.setActiveProfile(msg.profileId as string);
  if (!res.success) return null;
  const prof = await svc.getProfileById(msg.profileId as string);
  if (!prof) return null;
  // dot 8.3.1: the CHOSEN model wins; the profile key is copied to the flat key.
  await syncFlatFromProfile(prof, {
    chosenModel: msg.model, secrets: deps.secrets, profileId: msg.profileId,
  });
  return prof;
}

/**
 * dot 8.3.2: keep the Settings "Active" badge consistent after a flat pick —
 * activate the matching profile when one exists, else CLEAR activeProfileId
 * (otherwise the table still shows the old provider as Active while LMStudio
 * is running).
 */
async function syncActiveProfileForProvider(providerId: string, deps: ModelSwitchDeps): Promise<void> {
  if (!deps.globalState) return;
  const svc = new ProviderConfigService(deps.secrets as vscode.SecretStorage, deps.globalState);
  const rows = await svc.getProfileRows();
  const match = rows.find((r) => r.provider === providerId);
  if (match) {
    await svc.setActiveProfile(match.profileId);
  } else {
    await deps.globalState.update(ACTIVE_KEY, undefined);
  }
}

/** The no-profile branch: persist the chosen model (+ provider when it changes). */
async function writeFlatPick(msg: ModelSwitchMsg, currentProviderId: string, deps: ModelSwitchDeps): Promise<boolean> {
  // dot 8.3.1: an explicit pick ALWAYS persists the chosen model (even within
  // the same provider/profile) so a reload does not snap back to the old one.
  await writeLlmSetting("llm.model", msg.model === "auto" ? undefined : msg.model);
  if (!msg.providerId || msg.providerId === currentProviderId) return false;
  await writeLlmSetting("llm.provider", msg.providerId);
  await syncActiveProfileForProvider(msg.providerId, deps);
  return true;
}

/**
 * Rebuild the provider + EVICT the SessionHost ONLY when the provider/profile
 * REALLY changed (dot 8.3.1) — the cached host pins the old provider/baseUrl/key;
 * a model-only pick inside the active profile skips it. The active tab is
 * guarded against ""/"default" (not a real peer tab → PI_INVALID_TAB_ID).
 */
function evictIfChanged(currentProviderId: string, prevProfileId: string, deps: ModelSwitchDeps): void {
  const newProfileId = deps.globalState?.get<string>(ACTIVE_KEY) || "";
  const newProviderId = getSetting<string>("llm.provider", "llm.provider", currentProviderId);
  if (newProviderId === currentProviderId && newProfileId === prevProfileId) return;
  if (deps.secrets) deps.getEngine().setLlmProvider(createLlmProvider(deps.secrets));
  const tabId = deps.getEngine().getActiveTabId();
  if (tabId && tabId !== "default") evictSessionHost(deps.workspaceRoot, tabId);
}

/**
 * SA4E-454 dot 8.4.1 Muc 3 — push the new model into the OPEN tab's cached
 * host (dot 8.3.1: a model-only pick keeps the host — no useless evict — but
 * the cached host PINNED the old model). `getSessionHost` reads the cache
 * WITHOUT creating one; no cached host (or an older host without setModelId)
 * is a no-op.
 */
async function syncOpenTabModel(msg: ModelSwitchMsg, deps: ModelSwitchDeps): Promise<void> {
  const tabId = deps.getEngine().getActiveTabId();
  if (!tabId || tabId === "default") return;
  try {
    // best-effort: the model push must NEVER break the switch (unit-test mocks
    // may narrow the registry module to evictSessionHost only).
    const host = await getSessionHost(deps.workspaceRoot, tabId);
    await host?.setModelId?.(msg.model);
  } catch { /* best-effort — never break the switch */ }
}

/**
 * Apply one EXPLICIT model pick. Returns true when the provider/profile
 * changed (the caller refreshes status + evicts nothing here — see above).
 */
/** The gateway capture AFTER the switch (dot 8.5 Muc 7.4 — same-tab keep). */
function captureAfterSwitch(
  msg: ModelSwitchMsg, sameProvider: boolean,
  prev: ReturnType<typeof getSessionHostGatewayContext>,
): void {
  resetSessionHostGatewayContext();
  // dot 8.5 Muc 7.4: a SAME-tab model switch (no evict) KEEPS the capture
  // (baseUrl/bridge/credentials) with the NEW model — wiping it made the
  // worker spawns lose the coordinator's provider until the next turn.
  if (sameProvider && prev) {
    setSessionHostGatewayContext({ ...prev, configuredModelId: msg.model, nCtxDetected: undefined }, { force: true });
  }
}

export async function applyExplicitModelSwitch(
  msg: ModelSwitchMsg, currentProviderId: string, deps: ModelSwitchDeps,
): Promise<boolean> {
  const prevProfileId = deps.globalState?.get<string>(ACTIVE_KEY) || "";
  const prevProviderId = getSetting<string>("llm.provider", "llm.provider", currentProviderId);
  const switched = msg.profileId
    ? (await switchToProfile(msg, deps)) !== null
    : await writeFlatPick(msg, currentProviderId, deps);
  invalidateProviderTurnConfigCache();
  evictIfChanged(currentProviderId, prevProfileId, deps);
  const sameProvider = getSetting<string>("llm.provider", "llm.provider", currentProviderId) === prevProviderId
    && (deps.globalState?.get<string>(ACTIVE_KEY) || "") === prevProfileId;
  // SA4E-454 dot 8.4.1 Muc 3: drop the stale capture + probe on EVERY switch.
  captureAfterSwitch(msg, sameProvider, getSessionHostGatewayContext());
  const probe = probeStateOf(deps.getEngine());
  if (probe) resetContextProbeState(probe);
  await syncOpenTabModel(msg, deps);
  deps.refresh();
  return switched;
}
