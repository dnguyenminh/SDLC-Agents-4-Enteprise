/**
 * SA4E-482 — Attachment adapter unit tests (OI-03, OI-05, SEC-02, SEC-03).
 */
import { describe, it, expect } from "vitest";
import * as path from "node:path";
import {
  extractTurnImages,
  extractFileContextRefs,
  hasContent,
  isPathWithinWorkspace,
  resolveDelegationOnly,
  sanitizeAttachmentName,
  summarizeAttachments,
} from "../attachment-adapter";
import { MAX_ATTACHMENTS_PER_ITEM, MAX_IMAGE_BASE64_BYTES } from "../steer-queue-protocol";

describe("attachment-adapter (SEC-02, SEC-03, OI-03)", () => {
  it("extracts valid raster base64 images and rejects image/svg+xml and MIME mismatches", () => {
    const out = extractTurnImages([
      { name: "ok.png", type: "image/png", size: 10, uri: "data:image/png;base64,aGVsbG8=" },
      { name: "evil.svg", type: "image/svg+xml", size: 10, uri: "data:image/svg+xml;base64,PHN2Zz4=" },
      { name: "mismatch.png", type: "image/png", size: 10, uri: "data:image/jpeg;base64,aGVsbG8=" },
    ]);
    expect(out).toEqual([{ mimeType: "image/png", data: "aGVsbG8=" }]);
  });

  it("caps extracted images at MAX_ATTACHMENTS_PER_ITEM and drops oversized base64", () => {
    const many = Array.from({ length: MAX_ATTACHMENTS_PER_ITEM + 2 }, (_, i) => ({
      name: `img-${i}.png`, type: "image/png", size: 10, uri: "data:image/png;base64,aGVsbG8=",
    }));
    expect(extractTurnImages(many)?.length).toBe(MAX_ATTACHMENTS_PER_ITEM);

    const huge = "A".repeat(MAX_IMAGE_BASE64_BYTES + 1);
    expect(extractTurnImages([
      { name: "huge.png", type: "image/png", size: huge.length, uri: `data:image/png;base64,${huge}` },
    ])).toBeUndefined();
  });

  it("validates workspace path containment and blocks traversal (SEC-02)", () => {
    const root = path.resolve("/tmp/ws-sa4e482");
    expect(isPathWithinWorkspace("src/app.ts", root)).toBe(true);
    expect(isPathWithinWorkspace("../outside.txt", root)).toBe(false);
    expect(isPathWithinWorkspace("", root)).toBe(false);
  });

  it("maps non-image files inside workspace to path refs and outside/data URIs to sanitized text", () => {
    const root = path.resolve("/tmp/ws-sa4e482");
    const refs = extractFileContextRefs([
      { name: "notes.md", type: "text/markdown", size: 42, uri: "docs/notes.md" },
      { name: "secret\nname.txt", type: "text/plain", size: 9, uri: "../../etc/passwd" },
      { name: "icon.svg", type: "image/svg+xml", size: 12, uri: "data:image/svg+xml;base64,PHN2Zz4=" },
    ], root);
    expect(refs[0]).toEqual({ type: "file", label: "notes.md", path: "docs/notes.md" });
    expect(refs[1].content).toContain("secret name.txt");
    expect(refs[1].path).toBeUndefined();
    expect(refs[2].label).toBe("icon.svg");
  });

  it("strips base64 uri in summarizeAttachments (SEC-03)", () => {
    const sum = summarizeAttachments([
      { name: "pic.png", type: "image/png", size: 123, uri: "data:image/png;base64,SUPERSECRET" },
    ]);
    expect(sum).toEqual([{ name: "pic.png", type: "image/png", size: 123 }]);
    expect(JSON.stringify(sum)).not.toContain("SUPERSECRET");
  });

  it("handles hasContent, sanitizeAttachmentName, and resolveDelegationOnly (OI-05)", () => {
    expect(hasContent("   ", [])).toBe(false);
    expect(hasContent("hi", [])).toBe(true);
    expect(hasContent("", [{ name: "a", type: "text/plain", size: 1, uri: "" }])).toBe(true);
    expect(sanitizeAttachmentName("\u0000\n")).toBe("attachment");
    expect(resolveDelegationOnly("tab-1", [{ mimeType: "image/png", data: "abc" }])).toBe(false);
  });
});
