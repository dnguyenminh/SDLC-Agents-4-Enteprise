/**
 * SA4E-476 — extension mirror of the backend workspace allowlist.
 *
 * The folders OPEN in this VS Code window are ALWAYS registered (REQUIRED roots) —
 * the extension mirror of the backend `mergeRequiredRoots` (SA4E-475) — so
 * `base_dir` = the open workspace folder (repo root) is accepted even when the
 * operator configures extra roots. The setting / env var stay ADDITIONAL roots
 * (setting first, env fallback for the extras only) and containment is NOT widened:
 * a root outside every open workspace folder is still rejected with the
 * byte-identical legacy message.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { resolveWorkspacePath } from "../PathResolver";
import { Base64ProxyService } from "../Base64ProxyService";
import type { ToolSchema } from "../Base64ProxyService/types";
import {
  getExtensionAllowlistRoots,
  getExtensionWorkspaceRoots,
  isRootAllowlisted,
  setAllowlistMirrorSources,
} from "../allowlist-mirror";
import { resetDefaultTrust } from "../worktree-open-folders";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "sa4e-476-"));
const FOLDER_A = path.join(TMP, "folder-a");
const FOLDER_B = path.join(TMP, "folder-b");
const OUTSIDE = path.join(TMP, "outside");
const ENV_ROOT = path.join(TMP, "env-root");

/** Legacy rejection text — byte-identical to the pre-feature message. */
const legacyMessage = (base: string): string =>
  `PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root '${base}' is not registered in the allowlist. ` +
  "Configure MCP_WORKSPACE_ROOTS to include this path.";

/** `mem_ingest_file` schema — the extension proxies file_path → content_base64 for it. */
const INGEST_TOOL: ToolSchema = {
  name: "mem_ingest_file",
  description: "Ingest a document by file path.",
  inputSchema: {
    type: "object",
    properties: { file_path: { type: "string" }, content_base64: { type: "string" } },
    required: ["file_path", "content_base64"],
  },
};

beforeAll(() => {
  for (const dir of [FOLDER_A, FOLDER_B, OUTSIDE, ENV_ROOT]) fs.mkdirSync(dir, { recursive: true });
});

afterAll(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
});

afterEach(() => {
  setAllowlistMirrorSources(null);
  delete process.env.MCP_WORKSPACE_ROOTS;
  resetDefaultTrust();
});

describe("SA4E-476 — open workspace folders are required roots", () => {
  it("AC-1: base_dir = the open workspace folder is admitted (trustSource allowlist)", () => {
    setAllowlistMirrorSources({ workspaceFolders: () => [FOLDER_A] });
    expect(isRootAllowlisted(FOLDER_A)).toBe(true);
    expect(resolveWorkspacePath("README.md", { baseDir: FOLDER_A }))
      .toMatchObject({ ok: true, rootSource: "workspace", trustSource: "allowlist", rootPath: path.resolve(FOLDER_A) });
  });

  it("AC-1: the open folder is registered even with no extra root configured", () => {
    setAllowlistMirrorSources({ workspaceFolders: () => [FOLDER_A], settingRoots: () => [], envRoots: () => [] });
    expect(getExtensionWorkspaceRoots().size).toBeGreaterThan(0);
    expect(isRootAllowlisted(FOLDER_A)).toBe(true);
  });

  it("AC-3: every open workspace folder is admitted (multi-root window)", () => {
    setAllowlistMirrorSources({ workspaceFolders: () => [FOLDER_A, FOLDER_B] });
    expect(isRootAllowlisted(FOLDER_A)).toBe(true);
    expect(isRootAllowlisted(FOLDER_B)).toBe(true);
    expect(resolveWorkspacePath("x.md", { baseDir: FOLDER_B })).toMatchObject({ ok: true, trustSource: "allowlist" });
  });

  it("AC-2: a root outside every open workspace folder is still rejected (byte-identical message)", () => {
    setAllowlistMirrorSources({ workspaceFolders: () => [FOLDER_A] });
    expect(isRootAllowlisted(OUTSIDE)).toBe(false);
    const r = resolveWorkspacePath("a", { baseDir: OUTSIDE });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe("PATH_REJECTED_OUTSIDE_ALLOWLIST");
    expect(r.message).toBe(legacyMessage(path.resolve(OUTSIDE)));
  });
});

describe("SA4E-476 — setting / env stay ADDITIONAL roots", () => {
  it("AC-4: the setting wins over the env var for the extras; the folder stays required", () => {
    setAllowlistMirrorSources({
      workspaceFolders: () => [FOLDER_A],
      settingRoots: () => [FOLDER_B],
      envRoots: () => [ENV_ROOT],
    });
    expect(isRootAllowlisted(FOLDER_A)).toBe(true);  // required root
    expect(isRootAllowlisted(FOLDER_B)).toBe(true);  // setting (additional)
    expect(isRootAllowlisted(ENV_ROOT)).toBe(false); // env ignored while the setting is set
  });

  it("AC-4: the env var is the fallback when the setting is empty", () => {
    process.env.MCP_WORKSPACE_ROOTS = ENV_ROOT;
    setAllowlistMirrorSources({ workspaceFolders: () => [FOLDER_A], settingRoots: () => [] });
    expect(isRootAllowlisted(FOLDER_A)).toBe(true);
    expect(isRootAllowlisted(ENV_ROOT)).toBe(true);
  });
});

describe("SA4E-476 — snapshot cache follows the open folders", () => {
  it("AC-5: opening/closing a folder invalidates the cached snapshot", () => {
    let folders: string[] = [FOLDER_A];
    setAllowlistMirrorSources({ workspaceFolders: () => folders });
    expect(isRootAllowlisted(FOLDER_A)).toBe(true);
    expect(isRootAllowlisted(FOLDER_B)).toBe(false);
    folders = [FOLDER_B]; // the window changed — same reader, no cache reset
    expect(isRootAllowlisted(FOLDER_B)).toBe(true);
    expect(isRootAllowlisted(FOLDER_A)).toBe(false);
  });

  it("AC-5: the enumerated roots follow the open folders", () => {
    let folders: string[] = [FOLDER_A];
    setAllowlistMirrorSources({ workspaceFolders: () => folders });
    expect(getExtensionAllowlistRoots().some((r) => path.resolve(r) === path.resolve(FOLDER_A))).toBe(true);
    folders = [FOLDER_B];
    expect(getExtensionAllowlistRoots().some((r) => path.resolve(r) === path.resolve(FOLDER_B))).toBe(true);
    expect(getExtensionAllowlistRoots().some((r) => path.resolve(r) === path.resolve(FOLDER_A))).toBe(false);
  });
});

describe("SA4E-476 — path semantics preserved", () => {
  it.skipIf(process.platform !== "win32")("allowlist keys stay case-folded on win32", () => {
    setAllowlistMirrorSources({ workspaceFolders: () => [FOLDER_A] });
    expect(isRootAllowlisted(FOLDER_A.toUpperCase())).toBe(true);
  });

  it.skipIf(process.platform !== "win32")("realpath parity: the junction spelling of an open folder is accepted", () => {
    const alias = path.join(TMP, "alias-a");
    fs.symlinkSync(FOLDER_A, alias, "junction");
    setAllowlistMirrorSources({ workspaceFolders: () => [FOLDER_A] });
    expect(isRootAllowlisted(alias)).toBe(true);
  });
});

describe("SA4E-476 — the extension tool-call path (integration)", () => {
  it("AC-1: mem_ingest_file with base_dir = the open workspace folder is proxied (no rejection)", () => {
    setAllowlistMirrorSources({ workspaceFolders: () => [FOLDER_A] });
    fs.writeFileSync(path.join(FOLDER_A, "doc.md"), "# hello\n");
    const service = new Base64ProxyService();
    service.detectFromToolList([INGEST_TOOL]);
    const out = service.proxyInput("mem_ingest_file", { file_path: "doc.md", base_dir: FOLDER_A });
    expect(out.file_path).toBe(path.join(FOLDER_A, "doc.md"));
    expect(out.content_base64).toBe(Buffer.from("# hello\n").toString("base64"));
  });

  it("AC-2: mem_ingest_file with base_dir outside every open folder still fails with the legacy text", () => {
    setAllowlistMirrorSources({ workspaceFolders: () => [FOLDER_A] });
    const service = new Base64ProxyService();
    service.detectFromToolList([INGEST_TOOL]);
    expect(() => service.proxyInput("mem_ingest_file", { file_path: "doc.md", base_dir: OUTSIDE }))
      .toThrow(legacyMessage(path.resolve(OUTSIDE)));
  });
});
