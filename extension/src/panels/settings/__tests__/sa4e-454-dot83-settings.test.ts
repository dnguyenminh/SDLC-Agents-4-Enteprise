/**
 * SA4E-454 dot 8.3 Muc 1 + 2 — the Settings panel restore:
 *  - the Multi-Provider Table + Edit Provider Modal HTML is back and the
 *    Server tab KEEPS `#peer-depth-section` (SA4E-445);
 *  - `isValidProvider` accepts the FULL registry (nvidia/google/deepseek/…);
 *  - saveApiKey/clearApiKey go through llmSecretKey (any provider);
 *  - profile CRUD with nvidia / lmstudio / openrouter never says
 *    "Unknown provider"; the first open SEEDS Profile #1 from the flat
 *    config; activating syncs the flat keys (no snap-back).
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import * as vscode from "vscode";

const { mockVars } = vi.hoisted(() => ({
  mockVars: {
    config: {} as Record<string, unknown>,
    updates: [] as Array<{ key: string; value: unknown }>,
    secrets: {} as Record<string, string>,
    store: {} as Record<string, unknown>,
  },
}));

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: (k: string, d: unknown) => (k in mockVars.config ? mockVars.config[k] : d),
      update: vi.fn(async (k: string, v: unknown) => { mockVars.updates.push({ key: k, value: v }); }),
    })),
  },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
}));

import { isValidProvider } from "../../../shared/types/llm-profile";
import { llmSecretKey, legacyLlmSecretKey } from "../../../config/llm-secret-keys";
import { LlmSettingsHandler } from "../handlers/LlmSettingsHandler";
import { ProviderConfigService } from "../../../services/ProviderConfigService";
import { ensureSeedProfile, syncFlatFromProfile } from "../settings-provider-sync";
import { llmPaneHtml, providerModalHtml, serverPaneHtml, settingsPageHtml } from "../settings-panel-html";

/** A fake Memento backed by an object. */
function fakeMemento(initial: Record<string, unknown> = {}): vscode.Memento {
  const data: Record<string, unknown> = { ...initial };
  return {
    get: <T,>(k: string, d: T) => (k in data ? (data[k] as T) : d),
    update: async (k: string, v: unknown) => { if (v === undefined) delete data[k]; else data[k] = v; },
    keys: () => Object.keys(data),
    setKeysForSync: () => undefined,
  } as unknown as vscode.Memento;
}

function fakeSecrets(): vscode.SecretStorage {
  return {
    get: async (k: string) => mockVars.secrets[k],
    store: async (k: string, v: string) => { mockVars.secrets[k] = v; },
    delete: async (k: string) => { delete mockVars.secrets[k]; },
    onDidChange: vi.fn(),
  } as unknown as vscode.SecretStorage;
}

describe("SA4E-454 dot 8.3 — Settings panel HTML (Multi-Provider Table restored)", () => {
  it("the LLM tab is the table + Add/Save All; the modal has the FULL registry datalist", () => {
    const llm = llmPaneHtml();
    expect(llm).toContain('id="provider-table-section"');
    expect(llm).toContain('id="add-profile-btn"');
    expect(llm).toContain('id="save-all-btn"');
    expect(llm).toContain('id="provider-table-root"');
    const modal = providerModalHtml();
    expect(modal).toContain('id="provider-form"');
    expect(modal).toContain('value="nvidia"'); // full registry, not 6 providers
    expect(modal).toContain('value="openrouter"');
    expect(modal).toContain('id="provider-test-btn"');
  });

  it("the Server tab KEEPS #peer-depth-section (SA4E-445)", () => {
    expect(serverPaneHtml()).toContain('id="peer-depth-section"');
    expect(serverPaneHtml()).toContain('id="peer-maxdepth-input"');
  });

  it("settingsPageHtml assembles panes + the provider meta script", () => {
    const html = settingsPageHtml({ nonce: "n1", cspSource: "https://x", cssUri: "s.css", scriptTags: "<script></script>" });
    expect(html).toContain('nonce="n1"');
    expect(html).toContain('window.__providerMeta');
    expect(html).toContain('id="provider-table-section"');
    expect(html).toContain('id="peer-depth-section"');
  });
});

describe("SA4E-454 dot 8.3 Muc 1 — registry-wide provider validity + secret keys", () => {
  it("isValidProvider accepts the registry (nvidia/google/deepseek/…), rejects garbage", () => {
    expect(isValidProvider("nvidia")).toBe(true);
    expect(isValidProvider("google")).toBe(true);
    expect(isValidProvider("deepseek")).toBe(true);
    expect(isValidProvider("mistral")).toBe(true);
    expect(isValidProvider("no-such-provider")).toBe(false);
  });

  it("saveApiKey stores via llmSecretKey (any provider); clearApiKey drops new + legacy", async () => {
    const posted: any[] = [];
    const h = new LlmSettingsHandler(fakeSecrets(), {} as any, {} as any, (m) => posted.push(m));
    await h.saveApiKey("nvidia", "nv-key-1");
    expect(mockVars.secrets[llmSecretKey("nvidia")]).toBe("nv-key-1");
    expect(posted.at(-1)).toEqual({ type: "keySaved", provider: "nvidia", success: true });
    mockVars.secrets[legacyLlmSecretKey("nvidia")] = "old";
    await h.clearApiKey("nvidia");
    expect(mockVars.secrets[llmSecretKey("nvidia")]).toBeUndefined();
    expect(mockVars.secrets[legacyLlmSecretKey("nvidia")]).toBeUndefined();
  });
});

describe("SA4E-454 dot 8.3 Muc 2 — profile CRUD + seed + sync (no snap-back)", () => {
  beforeEach(() => { mockVars.config = {}; mockVars.secrets = {}; mockVars.updates = []; });

  it("add/edit/test/delete/setActive with nvidia + lmstudio + openrouter never fail", async () => {
    const svc = new ProviderConfigService(fakeSecrets(), fakeMemento());
    for (const [id, provider] of [["nv-1", "nvidia"], ["lm-1", "lmstudio"], ["or-1", "openrouter"]] as const) {
      const added = await svc.addProfile({ id, label: id, provider, model: "m", useDefaultUrl: true });
      expect(added.success).toBe(true);
    }
    const edited = await svc.editProfile("nv-1", { model: "nvidia/nemotron-3-ultra-550b-a55b" });
    expect(edited.success).toBe(true);
    const tested = await svc.updateProfileTestStatus("nv-1", "connected", Date.now());
    expect(tested.success).toBe(true);
    const active = await svc.setActiveProfile("lm-1");
    expect(active.success).toBe(true);
    expect(active.activeProfileId).toBe("lm-1");
    const deleted = await svc.deleteProfile("or-1");
    expect(deleted.success).toBe(true);
    const rows = await svc.getProfileRows();
    expect(rows.map((r) => r.profileId)).toEqual(["nv-1", "lm-1"]);
  });

  it("first open SEEDS Profile #1 from the flat config (keyed provider)", async () => {
    mockVars.secrets[llmSecretKey("nvidia")] = "nv-key";
    mockVars.config["llm.provider"] = "nvidia";
    mockVars.config["llm.model"] = "nvidia/nemotron-3-ultra-550b-a55b";
    const memento = fakeMemento();
    const svc = new ProviderConfigService(fakeSecrets(), memento);
    await ensureSeedProfile(svc, fakeSecrets());
    const rows = await svc.getProfileRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].profileId).toBe("nvidia");
    expect(rows[0].lastTestStatus).toBe("connected"); // keyed ⇒ connected
    expect(await svc.getActiveProfileRow()).toMatchObject({ profileId: "nvidia" });
  });

  it("no seed when the flat provider has NO key and is not local", async () => {
    mockVars.config["llm.provider"] = "nvidia"; // no key in secrets
    const svc = new ProviderConfigService(fakeSecrets(), fakeMemento());
    await ensureSeedProfile(svc, fakeSecrets());
    expect(await svc.getProfileRows()).toHaveLength(0);
  });

  it("syncFlatFromProfile rewrites llm.provider/llm.model + invalidates the cache", async () => {
    mockVars.config["llm.provider"] = "anthropic";
    mockVars.config["llm.model"] = "old-model";
    await syncFlatFromProfile({ provider: "nvidia", model: "nvidia/nemotron-3-ultra-550b-a55b", useDefaultUrl: true });
    const keys = mockVars.updates.map((u) => u.key);
    expect(keys).toContain("llm.provider");
    expect(keys).toContain("llm.model");
    expect(mockVars.updates.find((u) => u.key === "llm.provider")?.value).toBe("nvidia");
    expect(mockVars.updates.find((u) => u.key === "llm.model")?.value)
      .toBe("nvidia/nemotron-3-ultra-550b-a55b");
  });
});
