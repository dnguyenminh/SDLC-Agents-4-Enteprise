/**
 * OS-level screenshot tool tests (ide_current_screenshot) — Windows only.
 *
 * BUG-UAT-15521-SHOT (found during 1.55.21 UAT):
 *   1. Path race — captureWindowsScreenshot() evaluated Date.now() three
 *      times (command string, saved file, returned path), so the returned
 *      path never matched the file on disk; callers had to hunt for the
 *      newest ide-screenshot-*.png in tmp.
 *   2. DPI clipping — the child PowerShell was not DPI-aware, so
 *      Screen.PrimaryScreen.Bounds reported scaled logical units and
 *      CopyFromScreen clipped the bottom/right of the physical screen
 *      (2000x1249 instead of the full 2560x1600 on a 125% display) —
 *      exactly where the IDE status bar and notification toasts live.
 *
 * The tool must (a) return the path of the file it actually saved and
 * (b) capture the FULL physical primary screen.
 */
import { describe, it, expect } from "vitest";
import { execSync } from "child_process";
import * as fs from "fs";
import {
  registerIdeControlTools,
} from "../mcp/ide-control-tools";
import { isLocalTool, executeLocalTool } from "../backend-local-tools";

interface PngSize {
  width: number;
  height: number;
}

function readPngSize(filePath: string): PngSize {
  const buf = fs.readFileSync(filePath);
  // PNG signature 8 bytes + IHDR length/type 8 bytes → width at 16, height at 20 (big-endian).
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** Physical pixel size of the primary screen, measured DPI-aware. */
function physicalPrimarySize(): PngSize {
  const ps =
    "Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public sealed class DpiProbe { [DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware(); }'; " +
    "[DpiProbe]::SetProcessDPIAware() | Out-Null; " +
    "Add-Type -AssemblyName System.Windows.Forms; " +
    "$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; " +
    "Write-Output ($b.Width.ToString() + 'x' + $b.Height.ToString())";
  const out = execSync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, {
    encoding: "utf-8",
    timeout: 30000,
  }).trim();
  const m = out.match(/(\d+)x(\d+)/);
  if (!m) { throw new Error("cannot probe physical screen size: " + out); }
  return { width: Number(m[1]), height: Number(m[2]) };
}

async function expectScreenshotPathOnDisk(): Promise<void> {
  registerIdeControlTools();
  const result: any = await executeLocalTool("ide_current_screenshot", {});
  expect(result.isError).toBe(false);
  const parsed = JSON.parse(result.content[0].text);
  expect(parsed.path).toBeTruthy();
  expect(
    fs.existsSync(parsed.path),
    `returned path must be the saved file: ${parsed.path}`
  ).toBe(true);
}

async function expectFullPhysicalScreenCapture(): Promise<void> {
  registerIdeControlTools();
  const physical = physicalPrimarySize();
  const result: any = await executeLocalTool("ide_current_screenshot", {});
  const parsed = JSON.parse(result.content[0].text);
  const size = readPngSize(parsed.path);
  expect(size.width).toBe(physical.width);
  expect(size.height).toBe(physical.height);
}

describe.skipIf(process.platform !== "win32")(
  "ide_current_screenshot (Windows, real capture)",
  () => {
    it("registers the tool", () => {
      registerIdeControlTools();
      expect(isLocalTool("ide_current_screenshot")).toBe(true);
    });

    it(
      "BUG-UAT-15521-SHOT: returned path exists on disk right after the call",
      expectScreenshotPathOnDisk,
      60000
    );

    it(
      "BUG-UAT-15521-SHOT: capture covers the FULL physical primary screen (DPI-aware)",
      expectFullPhysicalScreenCapture,
      60000
    );
  }
);
