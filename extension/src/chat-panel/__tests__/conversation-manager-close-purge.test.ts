/**
 * Hunt bug H1 — closeTab fires purgeSessionEvidence (async). A try/catch around
 * `void asyncFn()` never sees its rejection → unhandled rejection on tab close.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("../../pi-workflow/session-host/session-evidence-store.js", () => ({
  purgeSessionEvidence: vi.fn(() => Promise.reject(new Error("disk purge failed"))),
}));
const { debugError } = vi.hoisted(() => ({ debugError: vi.fn() }));
vi.mock("../../debug-logger", () => ({ debugLog: vi.fn(), debugError }));

import { ConversationManager } from "../conversation-manager";

describe("ConversationManager.closeTab purge failure", () => {
  it("handles a rejected purge (no unhandled rejection) and reports it", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    try {
      const m = new ConversationManager(10);
      const second = m.createTab("second");
      m.closeTab(second.id);
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toEqual([]);
      expect(debugError).toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
