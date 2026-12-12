/**
 * DEFECT-CDP-01 — Unit tests for IdeSessionManager + ide_launch / ide_evaluate:
 *  1) launch() strips ELECTRON_RUN_AS_NODE from child spawn env
 *  2) launch() & ide_launch append optional workspacePath to spawn args
 *  3) evaluate() & ide_evaluate support frameUrlPattern (substring/regex/nested iframe)
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildCleanSpawnEnv, buildLaunchArgs, findMatchingFrame } from "../ide-cdp-helpers";
import { CDP_TOOL_SPECS } from "../ide-control-tools/cdp-tool-specs";
import { IdeLaunchError } from "../ide-launch-helpers";

const { spawnMock, resolveBinaryMock, waitForDevtoolsPortMock } = vi.hoisted(() => ({
  spawnMock: vi.fn(() => ({ pid: 4242 })),
  resolveBinaryMock: vi.fn(() => "C:\\Program Files\\Kiro\\Kiro.exe"),
  waitForDevtoolsPortMock: vi.fn(async () => "9222"),
}));

vi.mock("child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("child_process")>();
  return { ...actual, spawn: spawnMock };
});

vi.mock("../ide-launch-helpers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../ide-launch-helpers")>();
  return {
    ...actual,
    resolveBinary: resolveBinaryMock,
    waitForDevtoolsPort: waitForDevtoolsPortMock,
  };
});

import { IdeSessionManager } from "../ide-session-manager";

describe("DEFECT-CDP-01 — IdeSessionManager launch & frame evaluation", () => {
  const tmpDirs: string[] = [];
  const prevElectronNode = process.env.ELECTRON_RUN_AS_NODE;

  beforeEach(() => {
    spawnMock.mockClear();
    resolveBinaryMock.mockClear();
    waitForDevtoolsPortMock.mockClear();
  });

  afterEach(() => {
    if (prevElectronNode === undefined) delete process.env.ELECTRON_RUN_AS_NODE;
    else process.env.ELECTRON_RUN_AS_NODE = prevElectronNode;
    for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it("buildCleanSpawnEnv strips ELECTRON_RUN_AS_NODE while preserving other vars", () => {
    const clean = buildCleanSpawnEnv({ ELECTRON_RUN_AS_NODE: "1", PATH: "/usr/bin", CUSTOM: "ok" });
    expect("ELECTRON_RUN_AS_NODE" in clean).toBe(false);
    expect(clean.PATH).toBe("/usr/bin");
    expect(clean.CUSTOM).toBe("ok");
  });

  it("launch() strips ELECTRON_RUN_AS_NODE in spawn env and appends workspacePath to args", async () => {
    process.env.ELECTRON_RUN_AS_NODE = "1";
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "sa4e-cdp-test-"));
    tmpDirs.push(profileDir);

    const mgr = new IdeSessionManager();
    const session = await mgr.launch("kiro", undefined, profileDir, 9222, 30, "C:\\projects\\demo");

    expect(session.cdpEndpoint).toBe("http://127.0.0.1:9222");
    expect(spawnMock).toHaveBeenCalledTimes(1);
    const [_bin, args, opts] = spawnMock.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }];
    expect(args[args.length - 1]).toBe("C:\\projects\\demo");
    expect(opts.env).toBeDefined();
    expect("ELECTRON_RUN_AS_NODE" in opts.env).toBe(false);
  });

  it("buildLaunchArgs omits workspacePath when blank and rejects control characters", () => {
    const plain = buildLaunchArgs(0, "/tmp/p", "   ");
    expect(plain).toHaveLength(5);
    expect(() => buildLaunchArgs(0, "/tmp/p", "/tmp/bad\0path")).toThrow(IdeLaunchError);
  });

  it("evaluate() targets matching nested vscode-webview frame for substring & regex, else falls back to page", async () => {
    const pageEval = vi.fn(async (s: string) => `page:${s}`);
    const webviewEval = vi.fn(async (s: string) => `webview:${s}`);
    const nestedWebviewFrame = {
      url: () => "vscode-webview://1234-abc/index.html?id=sdlcChatPanel&purpose=webviewView",
      evaluate: webviewEval,
      childFrames: () => [],
    };
    const hostFrame = {
      url: () => "vscode-file://vscode-app/workbench.html",
      evaluate: vi.fn(),
      childFrames: () => [nestedWebviewFrame],
    };
    const fakePage = {
      url: () => "vscode-file://vscode-app/workbench.html",
      evaluate: pageEval,
      frames: () => [hostFrame],
    };

    const mgr = new IdeSessionManager();
    (mgr as unknown as { sessions: Map<string, unknown> }).sessions.set("ide-1", {
      id: "ide-1",
      ide: "kiro",
      cdpEndpoint: "http://127.0.0.1:9222",
      spawnedByLaunch: false,
      browser: { pages: async () => [fakePage] },
    });

    expect(await mgr.evaluate("ide-1", "1+1")).toBe("page:1+1");
    expect(await mgr.evaluate("ide-1", "document.title", "vscode-webview://")).toBe("webview:document.title");
    expect(await mgr.evaluate("ide-1", "window.ok", "vscode-webview://.*purpose=webviewView")).toBe("webview:window.ok");
    await expect(mgr.evaluate("ide-1", "1+1", "no-such-frame")).rejects.toBeInstanceOf(IdeLaunchError);
    expect(() => findMatchingFrame(fakePage, "[unclosed-regex")).toThrow(IdeLaunchError);
  });

  it("CDP_TOOL_SPECS expose workspacePath on ide_launch and frameUrlPattern on ide_evaluate", async () => {
    const launchSpec = CDP_TOOL_SPECS.find((s) => s.name === "ide_launch")!;
    const evalSpec = CDP_TOOL_SPECS.find((s) => s.name === "ide_evaluate")!;

    expect((launchSpec.inputSchema as { properties: Record<string, unknown> }).properties.workspacePath).toBeDefined();
    expect((evalSpec.inputSchema as { properties: Record<string, unknown> }).properties.frameUrlPattern).toBeDefined();

    const fakeMgr = {
      launch: vi.fn(async () => ({ id: "ide-1" })),
      evaluate: vi.fn(async () => "ok"),
    } as unknown as IdeSessionManager;

    await launchSpec.handler(fakeMgr, { ide: "kiro", workspacePath: "C:\\repo" });
    expect(fakeMgr.launch).toHaveBeenCalledWith("kiro", undefined, undefined, undefined, undefined, "C:\\repo");

    await evalSpec.handler(fakeMgr, { sessionId: "ide-1", script: "1+1", frameUrlPattern: "vscode-webview://" });
    expect(fakeMgr.evaluate).toHaveBeenCalledWith("ide-1", "1+1", "vscode-webview://");
  });
});
