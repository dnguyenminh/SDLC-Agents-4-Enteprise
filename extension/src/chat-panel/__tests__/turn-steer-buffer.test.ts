/**
 * SA4E-482 — TurnSteerBuffer unit tests (OI-01, SEC-03, SEC-10).
 */
import { describe, it, expect } from "vitest";
import { TurnSteerBuffer } from "../turn-steer-buffer";
import { MAX_STEER_PER_TURN, MAX_TEXT_LENGTH } from "../steer-queue-protocol";

describe("TurnSteerBuffer", () => {
  it("enqueues FIFO, emits pending, and drains synchronously with injected callback", () => {
    const events: any[] = [];
    const buf = new TurnSteerBuffer((m) => events.push(m));
    expect(buf.enqueue({ steerId: "s1", tabId: "t1", text: "first" }).ok).toBe(true);
    expect(buf.enqueue({ steerId: "s2", tabId: "t1", text: "second" }).ok).toBe(true);
    expect(events.map((e) => e.status)).toEqual(["pending", "pending"]);

    const drained = buf.drainAtSafeBoundary("t1");
    expect(drained?.steers.map((s) => s.steerId)).toEqual(["s1", "s2"]);
    expect(buf.pendingCount("t1")).toBe(0);

    drained!.onInjected();
    expect(events.slice(2).map((e) => [e.steerId, e.status])).toEqual([
      ["s1", "injected"],
      ["s2", "injected"],
    ]);
  });

  it("handles cancel-vs-drain race atomically (STEER_CANCEL_TOO_LATE)", () => {
    const events: any[] = [];
    const buf = new TurnSteerBuffer((m) => events.push(m));
    buf.enqueue({ steerId: "s1", tabId: "t1", text: "hi" });
    expect(buf.drainAtSafeBoundary("t1")?.steers.length).toBe(1);
    const late = buf.cancelPending("t1", "s1");
    expect(late.ok).toBe(false);
    expect(late.errorCode).toBe("STEER_CANCEL_TOO_LATE");
    expect(events.at(-1)).toMatchObject({ steerId: "s1", status: "not_injected", errorCode: "STEER_CANCEL_TOO_LATE" });
  });

  it("promotes un-drained steers in original FIFO order [S1, S2] with moved_to_queue (OI-01)", () => {
    const events: any[] = [];
    const buf = new TurnSteerBuffer((m) => events.push(m));
    buf.enqueue({ steerId: "s1", tabId: "t1", text: "S1" });
    buf.enqueue({ steerId: "s2", tabId: "t1", text: "S2" });

    const moved = buf.drainToQueueHead("t1", (_tab, items) => {
      expect(items.map((i) => i.text)).toEqual(["S1", "S2"]);
      return ["q-a", "q-b"];
    });
    expect(moved).toEqual(["q-a", "q-b"]);
    expect(events.slice(2)).toMatchObject([
      { steerId: "s1", status: "moved_to_queue", movedQueueItemId: "q-a" },
      { steerId: "s2", status: "moved_to_queue", movedQueueItemId: "q-b" },
    ]);
  });

  it("enforces MAX_STEER_PER_TURN, duplicate steerId (SEC-10), and MAX_TEXT_LENGTH (SEC-03)", () => {
    const buf = new TurnSteerBuffer(() => {});
    buf.enqueue({ steerId: "dup", tabId: "t1", text: "one" });
    expect(buf.enqueue({ steerId: "dup", tabId: "t1", text: "two" }).errorCode).toBe("INVALID_PAYLOAD");
    expect(buf.enqueue({ steerId: "long", tabId: "t1", text: "x".repeat(MAX_TEXT_LENGTH + 1) }).errorCode).toBe("INVALID_PAYLOAD");
    for (let i = 1; i < MAX_STEER_PER_TURN; i++) {
      expect(buf.enqueue({ steerId: `s-${i}`, tabId: "t1", text: "ok" }).ok).toBe(true);
    }
    expect(buf.enqueue({ steerId: "overflow", tabId: "t1", text: "nope" }).errorCode).toBe("STEER_BUFFER_FULL");
  });

  it("cancels pending steer before drain and disposes tab cleanly", () => {
    const events: any[] = [];
    const buf = new TurnSteerBuffer((m) => events.push(m));
    buf.enqueue({ steerId: "s1", tabId: "t1", text: "one" });
    expect(buf.cancelPending("t1", "s1").ok).toBe(true);
    expect(events.at(-1).status).toBe("cancelled");
    buf.enqueue({ steerId: "s2", tabId: "t1", text: "two" });
    buf.disposeTab("t1");
    expect(buf.pendingCount("t1")).toBe(0);
  });
});
