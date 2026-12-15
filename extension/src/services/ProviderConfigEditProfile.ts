/**
 * ProviderConfigEditProfile — Edit profile operation for ProviderConfigService.
 * Separated for SRP (SA4E-390).
 */

import * as vscode from "vscode";
import { writeLlmApiKey, deleteLlmApiKey } from "../config/llm-secret-keys.js";
import type { ProfileTableRow, ProfileOpResult } from "../shared/types/llm-profile.js";
// SA4E-454 dot 8.3 Muc 1: provider validity comes from the registry.
import { isValidProvider } from "../shared/types/llm-profile.js";

const PROFILES_KEY = "llm.profiles";

export interface EditProfileDeps {
  getConfig: () => vscode.WorkspaceConfiguration;
  secrets: vscode.SecretStorage;
  invalidateCache: () => void;
  toTableRow: (p: any) => ProfileTableRow;
}

/** The validation of one edit (undefined = valid). */
function validateUpdates(updates: any, useDefault: boolean, baseUrl: string | undefined): string | undefined {
  if (updates.provider !== undefined && !isValidProvider(updates.provider)) return `Unknown provider: ${updates.provider}`;
  if (updates.label !== undefined && !updates.label.trim()) return "Profile label cannot be empty";
  if (updates.model !== undefined && !updates.model.trim()) return "Model cannot be empty";
  if (!useDefault && baseUrl) {
    try { new URL(baseUrl); } catch { return "Base URL must be a valid URL"; }
  }
  return undefined;
}

/** Merge the updates onto the current profile row. */
function mergedProfile(current: any, updates: any, useDefault: boolean, baseUrl: string | undefined): any {
  return {
    ...current,
    label: updates.label?.trim() ?? current.label,
    provider: updates.provider ?? current.provider,
    baseUrl: useDefault ? undefined : (baseUrl?.trim() || undefined),
    model: updates.model?.trim() ?? current.model,
    useDefaultUrl: useDefault,
    lastTestStatus: current.lastTestStatus,
    lastTestedAt: current.lastTestedAt,
  };
}

/** Store or drop the profile's API key. */
async function persistApiKey(deps: EditProfileDeps, profileId: string, apiKey: string | undefined): Promise<void> {
  if (apiKey === undefined) return;
  if (apiKey.trim()) await writeLlmApiKey(deps.secrets, profileId, apiKey.trim(), true);
  else await deleteLlmApiKey(deps.secrets, profileId, true);
}

/** Edit an existing profile. */
export async function editProfile(
  deps: EditProfileDeps,
  profileId: string,
  updates: Partial<Pick<ProfileTableRow, "label" | "provider" | "model" | "useDefaultUrl">> & { baseUrl?: string; apiKey?: string }
): Promise<ProfileOpResult> {
  try {
    const config = deps.getConfig();
    const fullProfiles = config.get<any[]>(PROFILES_KEY, []);
    const index = fullProfiles.findIndex((p: any) => p.id === profileId);
    if (index === -1) return { success: false, error: `Profile '${profileId}' not found` };
    const current = fullProfiles[index];
    const useDefault = updates.useDefaultUrl ?? current.useDefaultUrl;
    const baseUrl = updates.baseUrl !== undefined ? updates.baseUrl : current.baseUrl;
    // SA4E-454 dot 8.3 Muc 1: validation via the registry (full PROVIDER_REGISTRY).
    const error = validateUpdates(updates, useDefault, baseUrl);
    if (error) return { success: false, error };
    fullProfiles[index] = mergedProfile(current, updates, useDefault, baseUrl);
    await persistApiKey(deps, profileId, updates.apiKey);
    await config.update(PROFILES_KEY, fullProfiles, vscode.ConfigurationTarget.Global);
    deps.invalidateCache();
    const rows = fullProfiles.map((p: any) => deps.toTableRow(p));
    return { success: true, profiles: rows };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}