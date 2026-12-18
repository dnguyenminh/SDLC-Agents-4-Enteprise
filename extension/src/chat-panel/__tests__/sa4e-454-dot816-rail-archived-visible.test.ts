// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.7.16 — the Left Subagent Rail must show the WHOLE team.
 *
 * Live evidence (user screenshot): the coordinator planned 6+ doers, but the
 * rail showed only 2 in "Round 1 · Doers". Root cause (live session
 * `b590b3de`): 14 workers were spawned, ALL replied, but `closeSpawnedWorker`
 * archives each tab the moment it settles — and the rail hid archived tabs,
 * so the list kept shrinking. Fix: archived (settled) tabs stay visible with
 * their status; a recreated DOER (round 2, not a verifier) must not be
 * labelled "Verifiers".
 */
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

type S = Record<string, any>;

describe("SA4E-454 dot 8.7.16 — the rail shows SETTLED (archived) workers + correct round labels", () => {
  beforeEach(() => { installChatDom(); });

  it("an ARCHIVED settled worker stays visible with its status (done)", () => {
    const S = loadChatModules() as S;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: S.activeTabId, title: "sa-agent" } });
    const tab = S.tabs.find((t: any) => t.id === "w1");
    tab.subagentStatus = "done";
    tab.archived = true;
    S.renderSubagentRail();
    const el = document.querySelector('#subagent-rail .subagent-item[data-tab-id="w1"]');
    expect(el).not.toBeNull();
    expect(el!.className).toContain("status-done");
    const title = document.querySelector(".subagent-rail-title")!.textContent!;
    expect(title).toContain("1/1");
  });

  it("an ARCHIVED failed worker stays visible with status-failed", () => {
    const S = loadChatModules() as S;
    S.createTabFromHost({ payload: { tabId: "w2", parentTabId: S.activeTabId, title: "ui-agent" } });
    const tab = S.tabs.find((t: any) => t.id === "w2");
    tab.subagentStatus = "failed";
    tab.archived = true;
    S.renderSubagentRail();
    const el = document.querySelector('#subagent-rail .subagent-item[data-tab-id="w2"]');
    expect(el!.className).toContain("status-failed");
  });

  it("a RECREATED doer (round 2, not a verifier) groups under Round 1 · Doers", () => {
    const S = loadChatModules() as S;
    S.createTabFromHost({ payload: { tabId: "w3", parentTabId: S.activeTabId, title: "ui-agent" } });
    const tab = S.tabs.find((t: any) => t.id === "w3");
    tab.round = 2; // wave 2 recreate — but NOT a verifier
    S.renderSubagentRail();
    const head = document.querySelector('#subagent-rail .subagent-round-head')!;
    expect(head.textContent).toContain("Round 1 · Doers");
    expect(head.textContent).not.toContain("Verifiers");
  });

  it("a REAL verifier still groups under Round 2 · Verifiers", () => {
    const S = loadChatModules() as S;
    S.createTabFromHost({ payload: { tabId: "v1", parentTabId: S.activeTabId, title: "qa-agent" } });
    const tab = S.tabs.find((t: any) => t.id === "v1");
    tab.isVerifier = true;
    S.renderSubagentRail();
    const heads = Array.from(document.querySelectorAll('#subagent-rail .subagent-round-head')).map((h) => h.textContent);
    expect(heads.some((h) => (h ?? "").includes("Round 2 · Verifiers"))).toBe(true);
  });

  it("the running count in the header still excludes done/failed", () => {
    const S = loadChatModules() as S;
    S.createTabFromHost({ payload: { tabId: "r1", parentTabId: S.activeTabId, title: "sa-agent" } });
    S.createTabFromHost({ payload: { tabId: "r2", parentTabId: S.activeTabId, title: "ui-agent" } });
    const t1 = S.tabs.find((t: any) => t.id === "r1");
    t1.subagentStatus = "running";
    const t2 = S.tabs.find((t: any) => t.id === "r2");
    t2.subagentStatus = "done";
    t2.archived = true;
    S.renderSubagentRail();
    const title = document.querySelector(".subagent-rail-title")!.textContent!;
    expect(title).toContain("(1/2)");
  });
});