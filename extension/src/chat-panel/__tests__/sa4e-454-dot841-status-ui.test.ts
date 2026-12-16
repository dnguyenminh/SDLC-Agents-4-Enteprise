// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.4.1 — Muc 6 + Muc 7.
 *
 * Muc 6 (P1 false VERIFIED): the verifier's DECLARED count alone stamped a
 * scope `VERIFIED (confirmed by verifier)` — `Bonsai-8B` verifiers PARROTED the
 * Doer's hallucinated `FINDING:` lines (`cast.ts`, `interactions`) with ZERO
 * [CONFIRMED]/[CORRECTED] cards and `verifiedCount = 0`, yet 5 scopes were
 * published as verified. A verifier that writes NO surviving verdict card
 * confirms NOTHING.
 *
 * Muc 7 (P2 UI): (a) the "Context usage at 97%" toast stayed visible forever
 * after switching to a fresh 0% tab; (b) background workers showed "· 0 tools"
 * because `tab.toolCount` only grew through `tab.live`.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { resolveScopeStatus } from "../../pi-workflow/peer/worker-findings-status-states";
import type { WorkerFindingIndexEntry } from "../../pi-workflow/session-host/worker-findings-types";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

function row(over: Partial<WorkerFindingIndexEntry>): WorkerFindingIndexEntry {
  return {
    role: "qa-agent", scope: "backend/src", round: 2, kbId: 2, workerTabId: "v1",
    verifier: true, declaredCount: 6, chars: 100,
    ...over,
  } as WorkerFindingIndexEntry;
}

describe("SA4E-454 dot 8.4.1 Muc 6 — a verdict-card-less verifier never stamps VERIFIED", () => {
  let ws: string;
  let verFile: string;
  let conFile: string;

  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), "d841-status-"));
    verFile = path.join(ws, "parrot.md");
    conFile = path.join(ws, "confirmed.md");
    fs.writeFileSync(verFile, "FINDING: e2e/src/cast.ts:12 — hallucinated cast bug\nFINDINGS: 6");
    fs.writeFileSync(conFile, "[CONFIRMED] backend/src/cast.ts:12 — the cast really is unsafe (quote: `as Foo`)\nFINDINGS: 6");
  });
  afterEach(() => fs.rmSync(ws, { recursive: true, force: true }));

  const doer = (verifiedCount = 0): WorkerFindingIndexEntry => row({
    verifier: false, round: 1, kbId: 1, workerTabId: "w1", declaredCount: 6, verifiedCount,
  });

  it("verifier parrots FINDING lines (0 cards) + verifiedCount=0 ⇒ UNVERIFIED, NEVER VERIFIED", () => {
    const family = [doer(0), row({ localPath: verFile, declaredCount: 6, verifiedCount: 0 })];
    expect(resolveScopeStatus(family[1]!, family)).toBe("UNVERIFIED");
  });

  it("same parrot but the Doer has quote-matched findings (verifiedCount>0) ⇒ QUOTE-MATCHED", () => {
    const family = [doer(2), row({ localPath: verFile, declaredCount: 6, verifiedCount: 0 })];
    expect(resolveScopeStatus(family[1]!, family)).toBe("QUOTE-MATCHED");
  });

  it("a verifier that REALLY wrote [CONFIRMED] still stamps VERIFIED", () => {
    const family = [doer(0), row({ localPath: conFile, declaredCount: 6, verifiedCount: 0 })];
    expect(resolveScopeStatus(family[1]!, family)).toBe("VERIFIED");
  });

  it("back-compat: in-memory bodies (no localPath) keep the legacy declared-count rule", () => {
    const family = [doer(0), row({ declaredCount: 6 })]; // no localPath at all
    expect(resolveScopeStatus(family[1]!, family)).toBe("VERIFIED");
  });
});

describe("SA4E-454 dot 8.4.1 Muc 7 — toast auto-hide + background worker tool count", () => {
  beforeEach(() => { installChatDom(); });

  it("(a) toast visible at 97% is HIDDEN after switching to a fresh 0% tab", () => {
    const S = loadChatModules() as Record<string, any>;
    const toast = document.getElementById("context-toast") as HTMLElement;
    S.updateContextIcon(17051, 17664); // 97% — the toast appears
    expect(toast.classList.contains("visible")).toBe(true);
    S.updateContextIcon(0, 32768); // a fresh 0% tab
    expect(toast.classList.contains("visible")).toBe(false);
  });

  it("(b) background worker (tab.live = null) counts tools 0 → 1 → 2 and the rail shows '2 tools'", () => {
    const S = loadChatModules() as Record<string, any>;
    const root = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: root, role: "dev-agent" } });
    const tab = S.getTab("w1");
    tab.live = null; // the worker has not streamed any turn state yet
    const toolCall = (id: string) => ({ type: "chat:toolCall", originTabId: "w1", toolCall: { id, name: "read_code_block", args: { file_path: "a.ts" }, status: "running" } });
    S.routeStreamEvent(toolCall("t1"));
    expect(tab.toolCount).toBe(1);
    S.routeStreamEvent(toolCall("t2"));
    expect(tab.toolCount).toBe(2);
    const item = document.querySelector('#subagent-rail .subagent-item[data-tab-id="w1"]') as HTMLElement;
    expect((item.querySelector(".subagent-meta") as HTMLElement).textContent).toContain("2 tools");
  });
});