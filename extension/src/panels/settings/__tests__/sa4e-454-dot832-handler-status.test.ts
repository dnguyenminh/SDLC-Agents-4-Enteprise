/**
 * SA4E-454 dot 8.3.2 — the P1/P2 status + key-sync fixes:
 *  - a modal Save right after a successful Test keeps lastTestStatus "connected"
 *    (addProfile/editProfile no longer reset it to "untested");
 *  - syncFlatFromProfile copies a profile-stored key onto the flat provider key
 *    when profileId ≠ provider (every runtime reader sees it immediately);
 *  - secretsWithExplicitKey falls back to the profile key (sdlcAgents.<id>ApiKey)
 *    so the table row's 🔄 Test reads the right secret.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import * as vscode from "vscode";

const { mockVars } = vi.hoisted(() => ({
  mockVars: {
    config: {} as Record<string, unknown>,
    statusUpdates: [] as Array<[string, string, number | string | undefined]>,
    stored: [] as Array<[string, string]>,
    secrets: {} as Record<string, string>,
    executeCommand: vi.fn(),
  },
}));

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: (k: string, d: unknown) => (k in mockVars.config ? mockVars.config[k] : d),
      update: vi.fn(async (k: string, v: unknown) => { mockVars.config[k] = v; }),
      inspect: vi.fn(() => undefined),
    })),
  },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
  commands: { executeCommand: (...a: unknown[]) => mockVars.executeCommand(...a) },
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
}));

vi.mock("../../pi-workflow/pi-provider-config-bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../pi-workflow/pi-provider-config-bridge")>();
  return { ...actual, invalidateProviderTurnConfigCache: vi.fn() };
});

const { profileServiceMock } = vi.hoisted(() => ({
  profileServiceMock: {
    addProfile: vi.fn(async () => ({ success: true, profiles: [], activeProfileId: "nv" })),
    editProfile: vi.fn(async () => ({ success: true, profiles: [] })),
    getProfileRows: vi.fn(async () => []),
    getActiveProfileRow: vi.fn(async () => null),
    getProfileById: vi.fn(async () => null),
    updateProfileTestStatus: vi.fn(async (id: string, status: string, at?: number | string) => {
      mockVars.statusUpdates.push([id, status, at]);
      return { success: true };
    }),
  },
}));

vi.mock("../../../services/ProviderConfigService", () => ({
  ProviderConfigService: class { constructor() { return profileServiceMock; } },
}));

import { ProfileSettingsHandler } from "../handlers/ProfileSettingsHandler";
import { syncFlatFromProfile } from "../settings-provider-sync";
import { secretsWithExplicitKey } from "../../../services/llm-probe";
import { llmSecretKey } from "../../../config/llm-secret-keys";

function fakeSecrets(): vscode.SecretStorage {
  return {
    get: async (k: string) => mockVars.secrets[k],
    store: async (k: string, v: string) => { mockVars.stored.push([k, v]); mockVars.secrets[k] = v; },
    delete: async (k: string) => { delete mockVars.secrets[k]; },
    onDidChange: undefined as any,
  } as unknown as vscode.SecretStorage;
}

describe("SA4E-454 dot 8.3.2 — modal Save keeps the just-tested 'connected' status", () => {
  beforeEach(() => {
    mockVars.config = {}; mockVars.statusUpdates = []; mockVars.stored = []; mockVars.secrets = {};
    profileServiceMock.addProfile.mockClear();
    profileServiceMock.updateProfileTestStatus.mockClear();
  });

  it("saveProfile with lastTestStatus connected → updateProfileTestStatus('connected')", async () => {
    const handler = new ProfileSettingsHandler(
      profileServiceMock as any, {} as any, () => undefined, fakeSecrets(),
    );
    await handler.handle({
      type: "saveProfile",
      payload: { id: "nv", label: "Nvidia", provider: "nvidia", model: "nvidia/x", useDefaultUrl: true, lastTestStatus: "connected", lastTestedAt: 123 },
    });
    expect(profileServiceMock.updateProfileTestStatus).toHaveBeenCalledWith("nv", "connected", 123);
  });

  it("saveProfile WITHOUT a test → status is left alone (no reset call)", async () => {
    const handler = new ProfileSettingsHandler(
      profileServiceMock as any, {} as any, () => undefined, fakeSecrets(),
    );
    await handler.handle({
      type: "saveProfile",
      payload: { id: "nv2", label: "Nvidia", provider: "nvidia", model: "nvidia/y", useDefaultUrl: true },
    });
    expect(profileServiceMock.updateProfileTestStatus).not.toHaveBeenCalled();
  });
});

describe("SA4E-454 dot 8.3.2 — profile key sync + 🔄 Test key resolution", () => {
  beforeEach(() => { mockVars.config = {}; mockVars.stored = []; mockVars.secrets = {}; });

  it("syncFlatFromProfile copies a profile key onto the flat provider key (profileId ≠ provider)", async () => {
    mockVars.secrets["sdlcAgents.nv-customApiKey"] = "profile-secret";
    await syncFlatFromProfile(
      { provider: "nvidia", model: "nvidia/x", useDefaultUrl: true },
      { secrets: fakeSecrets(), profileId: "nv-custom" },
    );
    expect(mockVars.stored).toContainEqual([llmSecretKey("nvidia"), "profile-secret"]);
  });

  it("secretsWithExplicitKey falls back to the profile key when no flat key exists", async () => {
    mockVars.secrets["sdlcAgents.nv-customApiKey"] = "profile-secret";
    const wrapped = secretsWithExplicitKey(fakeSecrets(), "nvidia", { profileId: "nv-custom" });
    expect(await wrapped.get(llmSecretKey("nvidia"))).toBe("profile-secret");
  });

  it("an explicit typed key still wins over the profile key", async () => {
    mockVars.secrets["sdlcAgents.nv-customApiKey"] = "profile-secret";
    const wrapped = secretsWithExplicitKey(fakeSecrets(), "nvidia", { explicitApiKey: "typed", profileId: "nv-custom" });
    expect(await wrapped.get(llmSecretKey("nvidia"))).toBe("typed");
  });
});
