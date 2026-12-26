import { describe, it, expect, vi } from "vitest";
import {
  normalizeRefName,
  resolveActiveRef,
  checkAncestorEvidence,
  injectRefIfSupported,
  GIT_REF_TIMEOUT_MS,
} from "../git-ref-resolver";

describe("git-ref-resolver (SA4E-481)", () => {
  it("normalizes refs/heads/ prefix and preserves exact case", () => {
    expect(normalizeRefName("refs/heads/SA4E-445")).toBe("SA4E-445");
    expect(normalizeRefName("refs/heads/feature/Foo")).toBe("feature/Foo");
    expect(normalizeRefName("refs/tags/v1.0")).toBe("refs/tags/v1.0");
  });

  it("rejects empty, invalid, and oversized ref names", () => {
    expect(normalizeRefName("")).toBeNull();
    expect(normalizeRefName("   ")).toBeNull();
    expect(normalizeRefName("feature..bad")).toBeNull();
    expect(normalizeRefName("refs/heads/bad name")).toBeNull();
    expect(normalizeRefName("refs/heads/-flag")).toBeNull();
    expect(normalizeRefName("a".repeat(256))).toBeNull();
  });

  it("resolves active ref with shell: false and 2s timeout", async () => {
    const execFn = vi.fn(async () => "refs/heads/SA4E-481\n");
    const ref = await resolveActiveRef("/repo", execFn);
    expect(ref).toBe("SA4E-481");
    expect(execFn).toHaveBeenCalledWith(
      "git",
      ["symbolic-ref", "--quiet", "HEAD"],
      expect.objectContaining({ cwd: "/repo", timeout: GIT_REF_TIMEOUT_MS, shell: false })
    );
  });

  it("returns undefined on detached HEAD, error, or timeout", async () => {
    const fail = vi.fn(async () => { throw new Error("detached or timeout"); });
    expect(await resolveActiveRef("/repo", fail)).toBeUndefined();
    expect(await resolveActiveRef("/repo", async () => "")).toBeUndefined();
  });

  it("returns ancestor evidence when branch is merged", async () => {
    const execFn = vi.fn(async (_cmd: string, args: string[]) => {
      if (args[0] === "rev-parse") return "8ddf70d2f1a9c0e3\n";
      return "";
    });
    const ev = await checkAncestorEvidence("SA4E-445", "main", "/repo", execFn);
    expect(ev).toMatchObject({
      mergeCheck: "ancestor",
      mergeCommitSha: "8ddf70d2f1a9c0e3",
    });
    expect(ev?.checkedAt).toBeTruthy();
  });

  it("returns undefined when ancestor check fails", async () => {
    const execFn = vi.fn(async () => { throw new Error("not ancestor"); });
    expect(await checkAncestorEvidence("SA4E-445", "main", "/repo", execFn)).toBeUndefined();
  });

  it("injects ref_name only on supported tools when not already set", async () => {
    const resolver = vi.fn(async () => "SA4E-445");
    for (const tool of ["mem_ingest", "mem_ingest_file", "kb_batch_index", "mem_search", "mem_generate"]) {
      const out = await injectRefIfSupported(tool, { content: "x" }, resolver);
      expect(out).toEqual({ content: "x", ref_name: "SA4E-445" });
    }
    expect(await injectRefIfSupported("other_tool", { a: 1 }, resolver)).toEqual({ a: 1 });
    expect(await injectRefIfSupported("mem_search", { ref_name: "custom" }, resolver)).toEqual({ ref_name: "custom" });
    expect(await injectRefIfSupported("mem_search", { q: "x" }, async () => undefined)).toEqual({ q: "x" });
  });
});
