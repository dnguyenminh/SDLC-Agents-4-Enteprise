/**
 * SA4E-445 — registerMcpLocalTools: extracted from RemoteBackendClient
 * constructor (was 28 lines of tool registration that pushed the file
 * past the 200-line limit).
 */
import * as vscode from "vscode";
import { PegaMcpTools } from "./mcp/PegaMcpTools";
import { registerPegaLocalTools } from "./mcp/pega-local-tools";
import { AtlassianCredentialService } from "./services/AtlassianCredentialService";
import { registerAtlassianLocalTools } from "./mcp/atlassian/index";
import { registerDevtoolsTools } from "./mcp/devtools-bridge";
import { registerIdeControlTools } from "./mcp/ide-control-tools";
import { registerDesignGateLocalTools } from "./tools/design-gate/design-gate-tool";

/**
 * Register all local MCP tools that do NOT require a running backend.
 * Called from RemoteBackendClient constructor. Each registration is
 * fail-open: a thrown error is logged and does not prevent the others.
 */
export function registerMcpLocalTools(secrets?: vscode.SecretStorage): void {
  if (secrets) {
    try {
      registerPegaLocalTools(new PegaMcpTools(secrets));
    } catch (err) {
      console.warn(`[RemoteBackendClient] Pega tools registration failed: ${(err as Error).message}`);
    }
    try {
      registerAtlassianLocalTools(new AtlassianCredentialService(secrets));
    } catch (err) {
      console.warn(`[RemoteBackendClient] Atlassian tools registration failed: ${(err as Error).message}`);
    }
    registerDevtoolsTools().catch((err) => {
      console.warn(`[RemoteBackendClient] DevTools tools registration failed: ${(err as Error).message}`);
    });
    try {
      registerIdeControlTools();
    } catch (err) {
      console.warn(`[RemoteBackendClient] IDE control tools registration failed: ${(err as Error).message}`);
    }
  }
  // Design-gate tools (no credentials needed → outside secrets gate)
  try {
    registerDesignGateLocalTools();
  } catch (err) {
    console.warn(`[RemoteBackendClient] Design gate tools registration failed: ${(err as Error).message}`);
  }
}
