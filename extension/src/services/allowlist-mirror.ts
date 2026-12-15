/**
 * SA4E-394 / SA4E-393 Addendum 5 — extension mirror of the backend workspace allowlist.
 * VS Code setting `sdlcAgents.workspace.workspaceRoots` (string[]), falling back to the
 * MCP_WORKSPACE_ROOTS env var. Backend remains the source of truth — deployments
 * configure both from the same values (DPG §6.1).
 *
 * SA4E-476 — the folders OPEN in this VS Code window are ALWAYS registered as REQUIRED
 * roots (extension mirror of the backend `mergeRequiredRoots`, SA4E-475): `base_dir` =
 * the open workspace folder (repo root) is accepted even when the operator configures
 * extra roots. The setting / env var stay ADDITIONAL roots — setting first, env
 * fallback — for the extras only; containment is NOT widened (a root outside every open
 * workspace folder is still rejected).
 *
 * OI-WT2 (realpath parity): every entry is stored under its resolved AND real spelling,
 * and a candidate is matched by resolved key then by realpath, exactly like the backend
 * `WorkspaceAllowlist.contains`. UNC/device candidates are never realpath-ed (SEC-WT-2).
 */
import * as path from "path";
import * as fs from "fs";
import { foldKey as foldFor, isUncOrDevice } from "./worktree-trust/path-fold";

/** Allowlist keys are case-folded on win32 (backend P7 semantics). */
function foldKey(p: string): string {
  return foldFor(p, process.platform);
}

interface Snapshot { cacheKey: string; keys: ReadonlySet<string>; roots: readonly string[] }
let cached: Snapshot | null = null;

/** Injectable allowlist sources — production reads VS Code / env; tests override. */
export interface AllowlistMirrorSources {
  /** Folders open in this VS Code window — REQUIRED roots (SA4E-476). */
  workspaceFolders: () => readonly string[];
  /** `sdlcAgents.workspace.workspaceRoots` setting (additional roots). */
  settingRoots: () => readonly string[];
  /** `MCP_WORKSPACE_ROOTS` env var (additional roots, fallback). */
  envRoots: () => readonly string[];
}

/** `vscode.workspace.workspaceFolders` — per call, never cached (UC-01 AF-2). */
function readVscodeWorkspaceFolders(): string[] {
  try {
    const vscode = require("vscode");
    const folders = vscode?.workspace?.workspaceFolders;
    if (!Array.isArray(folders)) return [];
    const out: string[] = [];
    for (const folder of folders) {
      const fsPath = folder?.uri?.fsPath;
      if (typeof fsPath === "string" && fsPath.trim() !== "") out.push(fsPath);
    }
    return out;
  } catch (e: any) {
    console.debug(`[allowlist-mirror] vscode require failed: ${e?.message ?? e}`);
    return []; // non-extension-host context (tests) — env fallback applies
  }
}

/** Setting `sdlcAgents.workspace.workspaceRoots` (additional roots). */
function readSettingRoots(): string[] {
  try {
    const vscode = require("vscode");
    const cfg = vscode?.workspace?.getConfiguration?.("sdlcAgents.workspace");
    const value = cfg?.get?.("workspaceRoots");
    return Array.isArray(value) ? value.filter((v: unknown): v is string => typeof v === "string") : [];
  } catch (e: any) {
    // Catch ALL errors including ReferenceError
    console.debug(`[allowlist-mirror] vscode require failed: ${e?.message ?? e}`);
    return []; // non-extension-host context (tests) — env fallback applies
  }
}

/** `MCP_WORKSPACE_ROOTS` env var (additional roots, fallback). */
function readEnvRoots(): string[] {
  const raw = process.env["MCP_WORKSPACE_ROOTS"];
  if (!raw) return [];
  return raw.split(path.delimiter);
}

const defaultSources: AllowlistMirrorSources = {
  workspaceFolders: readVscodeWorkspaceFolders,
  settingRoots: readSettingRoots,
  envRoots: readEnvRoots,
};

let sources: AllowlistMirrorSources = defaultSources;

/** Test seam — override the allowlist sources (null => restore the production readers). */
export function setAllowlistMirrorSources(next: Partial<AllowlistMirrorSources> | null): void {
  sources = next === null ? defaultSources : { ...defaultSources, ...next };
  cached = null; // the source changed → drop the stale snapshot
}

/** Raw configured EXTRA entries: setting first, env fallback. */
function readRawEntries(): readonly string[] {
  const fromSetting = sources.settingRoots();
  return fromSetting.length > 0 ? fromSetting : sources.envRoots();
}

/** REQUIRED entries — the workspace folders open in this window (SA4E-476). */
function readRequiredEntries(): readonly string[] {
  try {
    return sources.workspaceFolders()
      .map((p) => (typeof p === "string" ? p.trim() : ""))
      .filter((p) => p !== "");
  } catch (e: any) {
    console.debug(`[allowlist-mirror] workspace folder reader failed: ${e?.message ?? e}`);
    return [];
  }
}

/** Realpath of an existing, non-UNC entry; null when unavailable (ENOENT etc. is expected here). */
function realOrNull(resolved: string): string | null {
  if (isUncOrDevice(resolved, process.platform)) return null;
  try {
    return fs.realpathSync(resolved);
  } catch (e: any) {
    console.debug(`[allowlist-mirror] realpath unavailable for allowlist entry: ${e?.code ?? e?.message}`);
    return null;
  }
}

function buildSnapshot(raw: string[], cacheKey: string): Snapshot {
  const keys = new Set<string>();
  const roots: string[] = [];
  const add = (p: string): void => {
    if (!keys.has(foldKey(p))) { keys.add(foldKey(p)); roots.push(p); }
  };
  for (const entry of raw) {
    if (entry.trim() === "") continue;
    const resolved = path.resolve(entry.trim());
    add(resolved);
    const real = realOrNull(resolved);
    if (real !== null) add(real);
  }
  return { cacheKey, keys, roots };
}

/** Realpaths are computed once per distinct source string (E11.2). */
function snapshot(): Snapshot {
  const extras = readRawEntries();
  const required = readRequiredEntries();
  const cacheKey = JSON.stringify([extras, required]);
  if (cached === null || cached.cacheKey !== cacheKey) cached = buildSnapshot([...extras, ...required], cacheKey);
  return cached;
}

/** Folded allowlist keys (resolved + real spelling of every extra root and open folder). */
export function getExtensionWorkspaceRoots(): ReadonlySet<string> {
  return snapshot().keys;
}

/** Unfolded absolute roots (resolved + real) — enumerated by the worktree trusted-prefix gate. */
export function getExtensionAllowlistRoots(): readonly string[] {
  return snapshot().roots;
}

/** True when the normalized root (or its realpath) is registered in the allowlist mirror. */
export function isRootAllowlisted(normalizedRoot: string, allowlist?: ReadonlySet<string>): boolean {
  const set = allowlist ?? getExtensionWorkspaceRoots();
  if (set.size === 0) return false;
  const resolved = path.resolve(normalizedRoot);
  if (set.has(foldKey(resolved))) return true;
  const real = realOrNull(resolved); // UNC/device never reaches realpath (OI-WT2 guard)
  return real !== null && set.has(foldKey(real));
}
