/**
 * ide_current_* tool specs (SA4E-352) — control the CURRENT IDE via the
 * vscode API (no CDP, no restart needed). These tools execute in the
 * extension host process, giving direct access to the VSCode API of the
 * running IDE instance. Tools are hidden:true.
 */
import * as path from "path";
import * as os from "os";
import * as vscode from "vscode";
import type { IdeToolSpec } from "./types";

export const CURRENT_IDE_TOOL_SPECS: IdeToolSpec[] = [
  {
    name: "ide_current_executeCommand",
    description:
      "Execute a VSCode command by ID in the current IDE instance (no restart needed).",
    handler: async (_, args) => {
      const commandId = String(args.commandId ?? "");
      if (!commandId) throw new Error("commandId is required");
      const cmdArgs = Array.isArray(args.args) ? args.args : [];
      const result = await vscode.commands.executeCommand(commandId, ...cmdArgs);
      return result !== undefined ? { executed: true, commandId, result } : { executed: true, commandId };
    },
    inputSchema: {
      type: "object",
      properties: {
        commandId: { type: "string", description: "VSCode command ID (e.g., 'workbench.action.files.openFile')" },
        args: { type: "array", items: { type: "string" }, description: "Optional arguments for the command" },
      },
      required: ["commandId"],
    },
  },
  {
    name: "ide_current_openFile",
    description:
      "Open a file in the editor of the current IDE instance.",
    handler: async (_, a) => {
      const filePath = String(a.path ?? "");
      if (!filePath) throw new Error("path is required");
      const uri = vscode.Uri.file(filePath);
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc);
      return { opened: true, path: filePath };
    },
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Absolute file path to open" },
      },
      required: ["path"],
    },
  },
  {
    name: "ide_current_getActiveTab",
    description: "Get the title and path of the currently active editor tab.",
    handler: async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return { activeTab: null };
      return {
        title: editor.document.fileName ? path.basename(editor.document.fileName) : editor.document.uri.toString(),
        path: editor.document.fileName,
        language: editor.document.languageId,
      };
    },
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "ide_current_getWorkspace",
    description: "Get the workspace folders of the current IDE instance.",
    handler: async () => {
      const folders = vscode.workspace.workspaceFolders ?? [];
      return folders.map((f: any) => ({ name: f.name, uri: f.uri.fsPath }));
    },
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "ide_current_getSelection",
    description: "Get the current text selection in the active editor.",
    handler: async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return { selection: null };
      const sel = editor.selection;
      const text = editor.document.getText(sel);
      return {
        text,
        start: { line: sel.start.line, character: sel.start.character },
        end: { line: sel.end.line, character: sel.end.character },
      };
    },
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "ide_current_getSelectionText",
    description: "Get the selected text in the active editor (alias for ide_current_getSelection).",
    handler: async (_, _args) => {
      // alias
      const editor = vscode.window.activeTextEditor;
      if (!editor) return { text: "" };
      return { text: editor.document.getText(editor.selection) };
    },
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "ide_current_runTask",
    description:
      "Run a VSCode task by name.",
    handler: async (_, args) => {
      const taskName = String(args.taskName ?? "");
      if (!taskName) throw new Error("taskName is required");
      const tasks = await vscode.tasks.fetchTasks();
      const task = tasks.find((t: any) => t.name === taskName);
      if (!task) throw new Error(`Task "${taskName}" not found`);
      await vscode.tasks.executeTask(task);
      return { started: true, taskName };
    },
    inputSchema: {
      type: "object",
      properties: { taskName: { type: "string", description: "Task name from tasks.json" } },
      required: ["taskName"],
    },
  },
  {
    name: "ide_current_screenshot",
    description:
      "Capture a screenshot of the current IDE window (OS-level, no CDP needed). Windows: PowerShell + System.Drawing; macOS: screencapture; Linux: grim/gnome-screenshot.",
    handler: async (_, _args) => captureOsScreenshot(),
    inputSchema: { type: "object", properties: {}, required: [] },
  },
];

/**
 * OS-level screenshot of the current IDE window.
 * BUG-UAT-15521-SHOT (found during 1.55.21 UAT):
 *  - The Windows branch used to run a DPI-unaware PowerShell, so
 *    Screen.PrimaryScreen.Bounds reported scaled logical units and
 *    CopyFromScreen clipped the bottom/right of the physical screen —
 *    exactly where the IDE status bar and notification toasts render.
 *    SetProcessDPIAware is now called first so Bounds/CopyFromScreen work
 *    in physical pixels and the full screen is captured.
 *  - The old code evaluated Date.now() three times (unused command string,
 *    saved file name, returned path), so the returned path never matched
 *    the saved file. A single outPath is now shared by both.
 */
async function captureOsScreenshot(): Promise<unknown> {
  if (process.platform === "win32") {
    return captureWindowsScreenshot();
  } else if (process.platform === "darwin") {
    return captureMacScreenshot();
  } else {
    return captureLinuxScreenshot();
  }
}

function captureWindowsScreenshot(): { path: string } {
  const outPath = path.join(os.tmpdir(), `ide-screenshot-${Date.now()}.png`);
  const ps = [
    "Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public sealed class DpiFix { [DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware(); }'",
    "[DpiFix]::SetProcessDPIAware() | Out-Null",
    "Add-Type -AssemblyName System.Windows.Forms",
    "Add-Type -AssemblyName System.Drawing",
    "$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds",
    "$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)",
    "$g = [System.Drawing.Graphics]::FromImage($bmp)",
    "$g.CopyFromScreen(0,0,0,0,$bmp.Size)",
    `$bmp.Save('${outPath}')`,
    "$bmp.Dispose(); $g.Dispose()",
  ].join("; ");
  const { spawnSync } = require("child_process");
  const r = spawnSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf-8", timeout: 30000 });
  if (r.error || (typeof r.status === "number" && r.status !== 0)) {
    throw new Error(`ide_current_screenshot failed: ${(r.error && r.error.message) || (r.stderr || "").slice(0, 200)}`);
  }
  return { path: outPath };
}

function captureMacScreenshot(): { path: string } {
  const out = path.join(os.tmpdir(), `ide-screenshot-${Date.now()}.png`);
  require("child_process").execFileSync("screencapture", ["-x", "-S", out]);
  return { path: out };
}

function captureLinuxScreenshot(): { path: string } {
  const out = path.join(os.tmpdir(), `ide-screenshot-${Date.now()}.png`);
  try {
    require("child_process").execFileSync("gnome-screenshot", ["-f", out]);
  } catch {
    require("child_process").execFileSync("grim", [out]);
  }
  return { path: out };
}
