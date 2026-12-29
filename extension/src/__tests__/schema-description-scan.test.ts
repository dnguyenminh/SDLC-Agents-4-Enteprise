/**
 * SA4E-356 — SCAN-01 (schema descriptions, AC-4).
 * (STC SCAN-01; TDD §11.2/§11.5. Split from schema-description-scan.test.ts.)
 */
import { describe, it, expect } from "vitest";
import {
  getLocalToolDefinitions,
  getVisibleLocalToolDefinitions,
} from "../backend-local-tools";
import { FILE_PATH_SCHEMA_DESCRIPTION } from "../services/PathResolver";
import { Base64ProxyService } from "../services/Base64ProxyService";
import { registerJiraAttachmentTools } from "../mcp/atlassian/jira-attachment-tools";
import { registerConfluenceContentTools } from "../mcp/atlassian/confluence-content-tools";
import { createTestServer, postMcp } from "./wrapper-server.helpers";

const mockAtlassianClient = { request: async () => ({ status: 200, data: {} }) } as any;

function filePathProps(defs: Array<{ name: string; inputSchema: any }>) {
  return defs
    .map((d) => ({ name: d.name, filePath: d.inputSchema?.properties?.file_path }))
    .filter((e) => e.filePath !== undefined);
}

/** mem_ingest_file fixture — file_path WITHOUT description (M-1 verified hole #1). */
function memIngestTool(): any {
  return {
    name: "mem_ingest_file", description: "Ingest a file.",
    inputSchema: { type: "object", required: ["content_base64"], properties: { file_path: { type: "string" }, content_base64: { type: "string" } } },
  };
}

/** drawio_export_png fixture — stale=true carries the "reference only" text (M-1 hole #2). */
function drawioTool(stale: boolean): any {
  const filePath: Record<string, unknown> = { type: "string" };
  if (stale) filePath.description = "reference only";
  return {
    name: "drawio_export_png",
    description: stale ? "Export. Returns output_base64. file_path is reference only." : "Export. Returns output_base64.",
    inputSchema: { type: "object", required: ["content_base64"], properties: { file_path: filePath, content_base64: { type: "string" } } },
  };
}

describe("SCAN-01 inputSchema descriptions carry the resolution rule (AC-4)", () => {
  // STC: SCAN-01 step 1 — static surfaces (a) all defs, (b) visible defs.
  it("static tool definitions describe file_path with the workspace rule", () => {
    registerJiraAttachmentTools(mockAtlassianClient);
    registerConfluenceContentTools(mockAtlassianClient);
    for (const defs of [getLocalToolDefinitions(), getVisibleLocalToolDefinitions()]) {
      for (const entry of filePathProps(defs as any)) {
        expect(String(entry.filePath.description).toLowerCase()).toContain("workspace");
      }
    }
    // Audit rows #1–#5 static texts equal the shared constant (M-4, no drift).
    const byName = new Map(getLocalToolDefinitions().map((d: any) => [d.name, d]));
    for (const name of ["stream_write_file", "embed_image", "jira_attach_file", "confluence_add_attachment"]) {
      expect((byName.get(name) as any).inputSchema.properties.file_path.description).toBe(FILE_PATH_SCHEMA_DESCRIPTION);
    }
  });

  // STC: SCAN-01 step 2 — rewrite surface (c): M-1 always overwrites (both
  // verified holes: mem_ingest_file without description, drawio_export_png
  // with the stale "reference only" text); M-3 keeps type/required-shape.
  it("rewriteSchemasForLlm always overwrites file_path (M-1) and keeps shape (M-3)", () => {
    const proxy = new Base64ProxyService("/ws");
    proxy.detectFromToolList([memIngestTool(), drawioTool(true)]);
    const out = proxy.rewriteSchemasForLlm([memIngestTool(), drawioTool(true)]);
    for (const tool of out) {
      const props = tool.inputSchema!.properties as Record<string, any>;
      expect(props.file_path.description).toBe(FILE_PATH_SCHEMA_DESCRIPTION);
      expect(props.content_base64).toBeUndefined();
      expect(tool.inputSchema!.required).toContain("file_path");
      expect(tool.inputSchema!.required).not.toContain("content_base64");
      expect(tool.inputSchema!.type).toBe("object");
    }
  });

  // STC: SCAN-01 step 3 — find_tools surface (d) funnels through the rewrite.
  it("find_tools responses carry the rule (via WrapperServer)", async () => {
    const { server, deps } = createTestServer();
    await server.start(0);
    const port = server.listeningPort!;
    try {
      // Seed proxy detection via tools/list (production ordering — wrapper-server.test.ts pattern).
      await postMcp(port, { jsonrpc: "2.0", id: 0, method: "tools/list", params: {} });
      deps.restCallToolMock.result = { content: [{ type: "text", text: JSON.stringify({ tools: deps.restGetToolsMock.tools }) }] };
      const res = await postMcp(port, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "find_tools", arguments: { query: "drawio" } } });
      const parsed = JSON.parse(res.body.result.content[0].text);
      const drawio = parsed.tools.find((t: any) => t.name === "drawio_export_png");
      expect(String(drawio.inputSchema.properties.file_path.description).toLowerCase()).toContain("workspace");
      const names = parsed.tools.map((t: any) => t.name);
      expect(names).toContain("drawio_export_png");
    } finally {
      await server.stop();
    }
  });

  // STC: SCAN-01 step 4 — output_path params keep rule + derived-info suffix.
  it("output_path descriptions keep the rule plus derived-info suffix (M-2)", () => {
    registerJiraAttachmentTools(mockAtlassianClient);
    const byName = new Map(getLocalToolDefinitions().map((d: any) => [d.name, d]));
    const embedOut = (byName.get("embed_image") as any).inputSchema.properties.output_path
      .description as string;
    expect(embedOut).toContain(FILE_PATH_SCHEMA_DESCRIPTION);
    expect(embedOut).toContain("-embedded");

    const proxy = new Base64ProxyService("/ws");
    proxy.detectFromToolList([drawioTool(false)]);
    const [rewritten] = proxy.rewriteSchemasForLlm([drawioTool(false)]);
    const drawioOut = (rewritten.inputSchema!.properties as Record<string, any>).output_path.description as string;
    expect(drawioOut).toContain(FILE_PATH_SCHEMA_DESCRIPTION);
    expect(drawioOut).toContain(".drawio→.png");
    expect(drawioOut).toContain(".out appended");
  });
});

