/**
 * Regression & manifest consistency tests for VS Code command registration (DEFECT-03a).
 *
 * Ensures every command declared in `extension/package.json` (`contributes.commands`,
 * `contributes.menus`, `activationEvents`) has a matching `registerCommand(...)` call
 * in `extension/src/`, and verifies `sdlcAgents.openPlanCanvas` wires directly to
 * `panelManager.openPanel("planCanvas")`.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { registerCommands } from "../commands/CommandRegistrar";
import type { WebviewPanelManager } from "../webview-panel-manager";

interface ExtensionManifest {
  activationEvents?: string[];
  contributes?: {
    commands?: Array<{ command: string; title: string }>;
    menus?: Record<string, Array<{ command: string }>>;
  };
}

const SKIP_DIRS = new Set(["__tests__", "test", "third_party"]);
const REGISTER_CMD_RE = /registerCommand\s*\(\s*["']([^"']+)["']/g;
const registeredHandlers = vi.hoisted(() => new Map<string, () => unknown>());

vi.mock("vscode", () => ({
  commands: {
    registerCommand: vi.fn((id: string, fn: () => unknown) => {
      registeredHandlers.set(id, fn);
      return { dispose: vi.fn() };
    }),
  },
  window: { showInformationMessage: vi.fn(), showErrorMessage: vi.fn() },
  workspace: { workspaceFolders: [] },
}));

vi.mock("../injector", () => ({ injectAll: vi.fn(), injectSelective: vi.fn(), safeUpdate: vi.fn() }));
vi.mock("../indexer", () => ({ promptIndexAfterInject: vi.fn(), handleIndexWorkspace: vi.fn() }));
vi.mock("../webview-panel-manager", () => ({ WebviewPanelManager: vi.fn() }));
vi.mock("../mcp-injector", () => ({ removeBundledMcpConfig: vi.fn() }));
vi.mock("../symbol-search", () => ({ registerSymbolSearch: vi.fn() }));
vi.mock("../diagnostics-provider", () => ({ registerDiagnosticsProvider: vi.fn() }));
vi.mock("../ai-context-commands", () => ({ registerAIContextCommands: vi.fn() }));
vi.mock("../panels/security-panel", () => ({ SecurityPanel: vi.fn() }));
vi.mock("../panels/impact-panel", () => ({ showImpactAnalysis: vi.fn() }));
vi.mock("../panels/login-panel", () => ({ LoginPanel: vi.fn() }));
vi.mock("../panels/pega-ingester-panel", () => ({ PegaIngesterPanel: vi.fn() }));
vi.mock("../auth/AuthManager", () => ({ AuthManager: vi.fn() }));
vi.mock("../sidebar/tree-view-provider", () => ({ KiroTreeViewProvider: vi.fn() }));
vi.mock("../utils/panel-utils", () => ({ showUserError: vi.fn() }));
vi.mock("../utils/mcp-config-file", () => ({ writeJsonFile: vi.fn() }));
vi.mock("../commands/ConfigCommands", () => ({ registerConfigCommands: vi.fn() }));
vi.mock("../commands/status-handler", () => ({ handleStatus: vi.fn() }));

function readManifest(): ExtensionManifest {
  const manifestPath = path.resolve(__dirname, "..", "..", "package.json");
  return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as ExtensionManifest;
}

function extractCommandsFromFile(filePath: string, out: Set<string>): void {
  const source = fs.readFileSync(filePath, "utf8");
  REGISTER_CMD_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = REGISTER_CMD_RE.exec(source)) !== null) {
    out.add(match[1]);
  }
}

function collectRegisteredCommands(dir: string, out = new Set<string>()): Set<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) { collectRegisteredCommands(fullPath, out); }
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      extractCommandsFromFile(fullPath, out);
    }
  }
  return out;
}

function collectMenuCommands(menus?: Record<string, Array<{ command: string }>>): string[] {
  if (!menus) { return []; }
  return Object.values(menus).flatMap((entries) => entries.map((e) => e.command));
}

function collectActivationCommands(events?: string[]): string[] {
  if (!events) { return []; }
  return events
    .filter((e) => e.startsWith("onCommand:"))
    .map((e) => e.slice("onCommand:".length));
}

describe("Command manifest ↔ source registration consistency (DEFECT-03a)", () => {
  const manifest = readManifest();
  const declared = (manifest.contributes?.commands ?? []).map((c) => c.command);
  const srcRoot = path.resolve(__dirname, "..");
  const registered = collectRegisteredCommands(srcRoot);

  it("registers every command declared in package.json contributes.commands (zero orphans)", () => {
    const orphans = declared.filter((cmd) => !registered.has(cmd));
    expect(orphans).toEqual([]);
  });

  it("declares no duplicate command IDs in contributes.commands", () => {
    const unique = new Set(declared);
    expect(declared.length).toBe(unique.size);
  });

  it("declares and registers every command referenced by menus and activationEvents", () => {
    const declaredSet = new Set(declared);
    const referenced = [
      ...collectMenuCommands(manifest.contributes?.menus),
      ...collectActivationCommands(manifest.activationEvents),
    ];
    for (const cmd of referenced) {
      expect(declaredSet.has(cmd), `menu/activation command missing from contributes.commands: ${cmd}`).toBe(true);
      expect(registered.has(cmd), `menu/activation command not registered in src/: ${cmd}`).toBe(true);
    }
  });
});

describe("sdlcAgents.openPlanCanvas runtime wiring (DEFECT-03a)", () => {
  beforeEach(() => {
    registeredHandlers.clear();
    vi.clearAllMocks();
  });

  it("registers sdlcAgents.openPlanCanvas and opens the planCanvas panel", () => {
    const context = { subscriptions: [] as unknown[] } as unknown as vscode.ExtensionContext;
    const openPanel = vi.fn();
    const panelManager = { openPanel } as unknown as WebviewPanelManager;

    registerCommands(context, { panelManager, workspaceRoot: "C:\\work\\repo" });

    const handler = registeredHandlers.get("sdlcAgents.openPlanCanvas");
    expect(handler).toBeDefined();
    handler!();
    expect(openPanel).toHaveBeenCalledTimes(1);
    expect(openPanel).toHaveBeenCalledWith("planCanvas");
  });
});
