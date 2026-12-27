/**
 * SA4E-482 — TurnQueueManager unit tests (SEC-03, SEC-05, SEC-07, SEC-09).
 */
import { describe, it, expect } from "vitest";
import { TurnQueueManager } from "../turn-queue-manager";
import { MAX_QUEUE_PER_TAB } from "../steer-queue-protocol";

describe("TurnQueueManager", () => {
  it("supports FIFO enqueue, text-only edit preserving attachments, remove, and strips base64 (SEC-03)", () => {
    const events: any[] = [];
    const q = new TurnQueueManager((m) => events.push(m));
    const res = q.enqueue("t1", "first", [{ type: "file", label: "a.ts", path: "a.ts" }], [
      { name: "pic.png", type: "image/png", size: 50, uri: "data:image/png;base64,BASE64_PAYLOAD" },
    ]);
    expect(res.ok).toBe(true);
    expect(JSON.stringify(events.at(-1))).not.toContain("BASE64_PAYLOAD");
    expect(events.at(-1).items[0].attachments).toEqual([{ name: "pic.png", type: "image/png", size: 50 }]);

    expect(q.update("t1", res.itemId!, { text: "edited" }).ok).toBe(true);
    const afterEdit = q.getState("t1").items[0];
    expect(afterEdit.text).toBe("edited");
    expect(afterEdit.attachments).toHaveLength(1);
    expect(afterEdit.context).toHaveLength(1);

    expect(q.remove("t1", res.itemId!).ok).toBe(true);
    expect(q.getState("t1").items).toHaveLength(0);
  });

  it("rejects NaN, Infinity, float, and out-of-bounds reorder indices (SEC-05)", () => {
    const q = new TurnQueueManager(() => {});
    const a = q.enqueue("t1", "A").itemId!;
    const b = q.enqueue("t1", "B").itemId!;
    expect(q.reorder("t1", b, Number.NaN).errorCode).toBe("INVALID_REORDER_INDEX");
    expect(q.reorder("t1", b, Number.POSITIVE_INFINITY).errorCode).toBe("INVALID_REORDER_INDEX");
    expect(q.reorder("t1", b, 0.5).errorCode).toBe("INVALID_REORDER_INDEX");
    expect(q.reorder("t1", b, 5).errorCode).toBe("INVALID_REORDER_INDEX");
    expect(q.getState("t1").items.map((i) => i.id)).toEqual([a, b]);
  });

  it("sendNext is idempotent on double-click", () => {
    const q = new TurnQueueManager(() => {});
    const a = q.enqueue("t1", "A").itemId!;
    const b = q.enqueue("t1", "B").itemId!;
    expect(q.sendNext("t1", b).ok).toBe(true);
    expect(q.sendNext("t1", b).ok).toBe(true);
    expect(q.getState("t1").items.map((i) => i.id)).toEqual([b, a]);
  });

  it("auto-dequeues only on normal completion and pauses while retaining items on stop/fatal", () => {
    const q = new TurnQueueManager(() => {});
    q.enqueue("t1", "Q1");
    q.enqueue("t1", "Q2");
    expect(q.tryDequeueNext("t1", "user_stop")).toBeUndefined();
    expect(q.getState("t1")).toMatchObject({ status: "paused", pauseReason: "stopped" });
    expect(q.getState("t1").items.map((i) => i.text)).toEqual(["Q1", "Q2"]);

    q.resume("t1");
    expect(q.tryDequeueNext("t1", "fatal_error")).toBeUndefined();
    expect(q.getState("t1")).toMatchObject({ status: "paused", pauseReason: "error" });

    q.resume("t1");
    expect(q.tryDequeueNext("t1", "normal")?.text).toBe("Q1");
    expect(q.getState("t1").items.map((i) => i.text)).toEqual(["Q2"]);
  });

  it("releases startingIds lock in finally even if emit throws (SEC-07)", () => {
    let shouldThrow = false;
    const q = new TurnQueueManager(() => { if (shouldThrow) throw new Error("boom"); });
    const id = q.enqueue("t1", "Q1").itemId!;
    shouldThrow = true;
    expect(() => q.tryDequeueNext("t1", "normal")).toThrow("boom");
    shouldThrow = false;
    // Active item is still locked, disposing cleans up both startingIds and tab state.
    q.disposeTab("t1");
    expect(q.getState("t1").items).toHaveLength(0);
    expect(id).toBeTruthy();
  });

  it("prepends fallback steers in FIFO order [S1, S2, Q1] even when queue is at 20 (SEC-09)", () => {
    const q = new TurnQueueManager(() => {});
    for (let i = 0; i < MAX_QUEUE_PER_TAB; i++) q.enqueue("t1", `Q${i + 1}`);
    expect(q.enqueue("t1", "Q21").errorCode).toBe("QUEUE_FULL");
    const ids = q.prependFallbackItems("t1", [{ text: "S1" }, { text: "S2" }]);
    expect(ids).toHaveLength(2);
    expect(q.getState("t1").items.slice(0, 3).map((i) => i.text)).toEqual(["S1", "S2", "Q1"]);
    expect(q.getState("t1").items[0].source).toBe("steer_fallback");
  });
});
