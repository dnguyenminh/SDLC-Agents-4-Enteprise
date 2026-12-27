/**
 * SA4E-454 dot 8.3 Muc 2 — the Settings panel HTML (split out of SettingsPanel.ts
 * for ≤200 lines). LLM tab = SA4E-390 Multi-Provider Table (restored b5440b68:
 * table + Edit modal + Save All + full-registry datalist + meta script). The
 * Server tab KEEPS `#peer-depth-section` (SA4E-445); the Proxy tab is unchanged.
 */
import { PROVIDER_REGISTRY, getProviderDef } from "../../mcp/providers/provider-registry";

/** The <option> markup of the modal's provider combobox (full registry). */
export function providerDatalistOptions(): string {
  const catLabel: Record<string, string> = {
    cloud: "Cloud", gateway: "Gateway", local: "Local", enterprise: "Enterprise",
  };
  return PROVIDER_REGISTRY
    .map((p) => `<option value="${p.id}" label="${p.label} — ${catLabel[p.category] || p.category}"></option>`)
    .join("");
}

/** Inject per-provider metadata (label + baseUrl + local flag) for the modal + table. */
export function providerMetaScript(nonce: string): string {
  // SA4E-454 dot 8.3.1: `label` lets the modal + provider table show the nice
  // registry name ("Nvidia", "LM Studio") instead of the raw lowercase id.
  const meta: Record<string, { label: string; baseUrl: string; local: boolean }> = {};
  for (const p of PROVIDER_REGISTRY) {
    meta[p.id] = { label: p.label, baseUrl: p.baseUrl, local: !p.requiresApiKey };
  }
  return `<script nonce="${nonce}">window.__providerMeta = ${JSON.stringify(meta)};</script>`;
}

/** The LLM tab: multi-provider table + Connection Test (SA4E-390 AC1/AC2/AC5). */
export function llmPaneHtml(): string {
  return `<div class="tab-pane active" id="pane-llm" role="tabpanel">
    <!-- SA4E-390: multi-provider table — the legacy single "Choose provider"
         dropdown + single API key form were replaced by this table + Edit
         Provider modal + Save All (SA4E-454 dot 8.3 restore). -->
    <section class="card" id="provider-table-section">
      <div class="provider-table-header">
        <h2>&#129302; LLM Providers</h2>
        <div class="btn-row">
          <button id="add-profile-btn" class="btn primary">&#10133; Add Provider</button>
          <button id="save-all-btn" class="btn secondary" disabled>Save All</button>
        </div>
      </div>
      <p class="card-desc">Configure one or more LLM providers. Each row shows connection status; use Test to verify and Save All to persist.</p>
      <div id="provider-table-root"></div>
    </section>
    <section class="card" id="test-section"><h2>&#129514; Connection Test</h2><p class="card-desc">Send a test prompt to verify your LLM configuration works end-to-end.</p><div class="btn-row"><button id="test-llm-btn" class="btn primary">Test LLM</button></div><div id="test-result" class="test-result" style="display:none;"></div></section>
  </div>`;
}

/** The modal's provider combobox group (full-registry datalist). */
function providerGroupHtml(): string {
  return `<div class="form-group" id="provider-form-provider-group">
    <label for="provider-form-provider">Provider <span class="required">*</span></label>
    <input type="text" id="provider-form-provider" name="provider" list="provider-form-provider-list" autocomplete="off" placeholder="Type or pick a provider (e.g. lmstudio, anthropic, openrouter, nvidia)">
    <datalist id="provider-form-provider-list">${providerDatalistOptions()}</datalist>
    <div class="field-hint">${PROVIDER_REGISTRY.length} providers available — type to filter or pick from the list.</div>
    <div class="field-error" id="provider-form-provider-error" hidden></div>
  </div>`;
}

/** The modal's API-key group (password toggle, SecretStorage hint). */
function apiKeyGroupHtml(): string {
  return `<div class="form-group" id="provider-form-api-key-group">
    <label for="provider-form-api-key">API Key <span class="required">*</span></label>
    <div class="input-with-toggle">
      <input type="password" id="provider-form-api-key" name="apiKey" placeholder="Enter API key..." autocomplete="off">
      <button type="button" class="icon-btn" id="provider-toggle-key-visibility" title="Show/Hide" aria-label="Toggle API key visibility">&#128065;</button>
    </div>
    <div class="field-hint" id="provider-form-api-key-hint">Stored securely in VS Code SecretStorage. Never displayed in plain text.</div>
    <div class="field-error" id="provider-form-api-key-error" hidden></div>
  </div>`;
}

/** The modal's Base-URL group (default checkbox + override input). */
function baseUrlGroupHtml(): string {
  return `<div class="form-group">
    <label>Base URL</label>
    <div class="checkbox-group" style="margin-bottom:6px;"><label><input type="checkbox" id="provider-form-use-default-url" checked> Use default URL for this provider</label></div>
    <input type="text" id="provider-form-base-url" name="baseUrl" placeholder="Leave empty for default" disabled>
    <div class="field-error" id="provider-form-base-url-error" hidden></div>
  </div>`;
}

/** The modal's Model group (combobox filled by getProviderModels). */
function modelGroupHtml(): string {
  return `<div class="form-group">
    <label for="provider-form-model">Model <span class="required">*</span></label>
    <input type="text" id="provider-form-model" name="model" list="provider-form-model-list" autocomplete="off" placeholder="e.g. qwen-text, claude-3-sonnet, gpt-4o">
    <datalist id="provider-form-model-list"></datalist>
    <div class="field-hint" id="provider-form-model-hint"></div>
    <div class="field-error" id="provider-form-model-error" hidden></div>
  </div>`;
}

/** The modal's footer (Test / Cancel / Save). */
function modalFooterHtml(): string {
  return `<div class="modal-footer">
    <button type="button" id="provider-test-btn" class="btn secondary">Test Connection</button>
    <button type="button" id="provider-cancel-btn" class="btn danger-outline">Cancel</button>
    <button type="submit" id="provider-save-btn" class="btn primary" disabled>Save</button>
  </div>`;
}

/** The Edit Provider modal (SA4E-390 AC2/AC3) — hidden until Add/Edit. */
export function providerModalHtml(): string {
  return `<div id="provider-modal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="provider-modal-title">
    <div class="modal-backdrop"></div>
    <div class="modal-dialog">
      <div class="modal-header">
        <h3 id="provider-modal-title">Add Provider</h3>
        <button class="modal-close icon-btn" aria-label="Close">&#10005;</button>
      </div>
      <form id="provider-form">
        <div class="modal-body">
          ${providerGroupHtml()}
          ${apiKeyGroupHtml()}
          ${baseUrlGroupHtml()}
          ${modelGroupHtml()}
        </div>
        ${modalFooterHtml()}
      </form>
    </div>
  </div>`;
}

/** The Server tab — KEEPS `#peer-depth-section` (SA4E-445, do not drop). */
export function serverPaneHtml(): string {
  const pega = '<section class="card" id="pega-config-section"><h2>&#127970; Pega Platform Connection</h2><p class="card-desc">Configure Pega REST API credentials for rule indexing.</p><div class="form-group"><label for="pega-endpoint-input">Pega Endpoint URL</label><input type="text" id="pega-endpoint-input" placeholder="http://localhost:8080/prweb"></div><div class="form-group"><label for="pega-username-input">Operator ID (Username)</label><input type="text" id="pega-username-input" placeholder="admin@jira"></div><div class="form-group"><label for="pega-password-input">Password / Token</label><div class="input-with-toggle"><input type="password" id="pega-password-input" placeholder="Enter Pega password..." autocomplete="off"><button class="icon-btn" id="toggle-pega-password-visibility" title="Show/Hide" aria-label="Toggle Pega password visibility">&#128065;</button></div></div><div class="btn-row"><button id="save-pega-btn" class="btn primary">Save Pega Config</button><button id="test-pega-btn" class="btn secondary">Test Connection</button><button id="fetch-pega-btn" class="btn secondary">Fetch Pega Context</button></div><div id="pega-test-result" class="status-indicator"></div></section>';
  const atlassian = '<section class="card" id="atlassian-config-section"><h2>&#128279; Atlassian Connection</h2><p class="card-desc">Configure Jira/Confluence credentials for the Atlassian MCP server.</p><div class="form-group"><label for="atlassian-url-input">Jira Base URL</label><input type="text" id="atlassian-url-input" placeholder="https://company.atlassian.net"></div><div class="form-group"><label for="atlassian-email-input">Email</label><input type="text" id="atlassian-email-input" placeholder="user@company.com"></div><div class="form-group"><label for="atlassian-token-input">API Token / PAT</label><div class="input-with-toggle"><input type="password" id="atlassian-token-input" placeholder="Enter API token..." autocomplete="off"><button class="icon-btn" id="toggle-atlassian-token-visibility" title="Show/Hide" aria-label="Toggle Atlassian token visibility">&#128065;</button></div></div><div class="form-group"><label>Connection Type</label><div class="radio-group"><label class="radio-label"><input type="radio" name="atlassian-type" value="cloud" checked> Cloud (email + API token)</label><label class="radio-label"><input type="radio" name="atlassian-type" value="server"> Server/DC (username + PAT)</label></div></div><div class="btn-row"><button id="save-atlassian-btn" class="btn primary">Save</button><button id="test-atlassian-btn" class="btn secondary">Test Connection</button></div><div id="atlassian-test-result" class="status-indicator"></div></section>';
  const backend = '<section class="card" id="backend-mcp-section"><h2>&#127760; Backend MCP Server</h2><p class="card-desc">Configure the remote backend server URL.</p><div class="form-group"><label for="backend-url-input">Backend URL</label><input type="text" id="backend-url-input" placeholder="http://127.0.0.1:48721"></div><div class="form-group checkbox-group"><label for="allow-insecure-remote-chk"><input type="checkbox" id="allow-insecure-remote-chk" aria-describedby="allow-insecure-remote-warning"> Bypass HTTPS requirement for remote server</label><div id="allow-insecure-remote-warning" class="status-indicator warning" hidden aria-live="polite">⚠️ Traffic to a remote backend will be sent as unencrypted HTTP — credentials and data can be intercepted. Only enable on trusted private networks.</div></div><div class="btn-row"><button id="save-backend-url-btn" class="btn primary">Save URL</button><button id="test-backend-btn" class="btn secondary">Test Connection</button></div><div id="backend-test-result" class="status-indicator"></div></section>';
  const wrapper = '<section class="card" id="wrapper-mcp-section"><h2>&#9881; MCP Wrapper Server (Local)</h2><p class="card-desc">Configure the local MCP wrapper server port.</p><div class="form-group"><label for="mcp-port-input">Wrapper Server Port</label><input type="number" id="mcp-port-input" min="1" max="65535" placeholder="9181"></div><div class="form-group checkbox-group"><label><input type="checkbox" id="enable-mcp-server-chk"> Enable MCP wrapper server on startup</label></div><div class="btn-row"><button id="save-wrapper-btn" class="btn primary">Save</button><button id="restart-mcp-btn" class="btn secondary">Restart Wrapper Server</button></div><div id="wrapper-result" class="status-indicator"></div></section>';
  // SA4E-445 — MUST be kept (Agent Delegation / Max Depth).
  const peerDepth = '<section class="card" id="peer-depth-section"><h2>&#128101; Agent Delegation</h2><p class="card-desc">Max recursion depth for parent&harr;subagent delegation (how many levels of sub-agents a sub-agent may spawn). 1 = workers only, 2 = workers can spawn sub-workers, etc.</p><div class="form-group"><label for="peer-maxdepth-input">Max Depth</label><input type="number" id="peer-maxdepth-input" min="1" max="10" placeholder="3"></div><div class="btn-row"><button id="save-peer-depth-btn" class="btn primary">Save</button></div><div id="peer-depth-result" class="status-indicator"></div></section>';
  return `<div class="tab-pane" id="pane-server" role="tabpanel">${pega}${atlassian}${backend}${wrapper}${peerDepth}</div>`;
}

/** The Proxy tab (unchanged since the proxy work). */
export function proxyPaneHtml(): string {
  return `<div class="tab-pane" id="pane-proxy" role="tabpanel">
    <section class="card" id="proxy-mode-section"><h2>&#128274; Proxy Mode</h2><p class="card-desc">Choose how the extension connects to the internet.</p><div class="radio-group" id="proxy-mode-group"><label class="radio-label"><input type="radio" name="proxy-mode" value="none"> <strong>No Proxy</strong> &mdash; Direct connection</label><label class="radio-label"><input type="radio" name="proxy-mode" value="system" checked> <strong>System Proxy</strong> &mdash; Auto-detect from environment</label><label class="radio-label"><input type="radio" name="proxy-mode" value="manual"> <strong>Manual</strong> &mdash; Configure proxy server</label><label class="radio-label"><input type="radio" name="proxy-mode" value="curl"> <strong>Curl (NTLM/EDR)</strong> &mdash; Use curl.exe subprocess for corporate proxies</label><label class="radio-label"><input type="radio" name="proxy-mode" value="powershell"> <strong>PowerShell (NTLM/SSO)</strong> &mdash; Use Invoke-WebRequest for corporate proxies</label></div><div id="proxy-detected-info" class="status-indicator" style="display:none;"></div></section>
    <section class="card" id="proxy-manual-section" style="display:none;"><h2>&#9881; Manual Configuration</h2><div class="form-group"><label for="proxy-host-input">Proxy Host</label><input type="text" id="proxy-host-input" placeholder="proxy.company.com"></div><div class="form-group"><label for="proxy-port-input">Port</label><input type="number" id="proxy-port-input" min="1" max="65535" value="8080"></div><div class="form-group"><label for="proxy-bypass-input">Bypass List <span style="opacity:0.6">(comma-separated, supports *.domain.com)</span></label><input type="text" id="proxy-bypass-input" placeholder="localhost,127.0.0.1,::1"></div><div id="proxy-url-preview" class="proxy-url-preview"></div><div class="btn-row"><button id="save-proxy-btn" class="btn primary">Save Proxy</button></div><div id="proxy-save-result" class="status-indicator"></div></section>
    <section class="card" id="proxy-auth-section" style="display:none;"><h2>&#128273; Proxy Authentication</h2><p class="card-desc">Credentials are stored securely in VS Code SecretStorage.</p><div class="form-group"><label for="proxy-username-input">Username</label><input type="text" id="proxy-username-input" placeholder="proxy-user"></div><div class="form-group"><label for="proxy-password-input">Password</label><div class="input-with-toggle"><input type="password" id="proxy-password-input" placeholder="Enter password..." autocomplete="off"><button class="icon-btn" id="toggle-proxy-password" title="Show/Hide" aria-label="Toggle proxy password visibility">&#128065;</button></div></div><div class="btn-row"><button id="save-proxy-creds-btn" class="btn primary">Save Credentials</button><button id="clear-proxy-creds-btn" class="btn danger-outline">Clear Credentials</button></div><div id="proxy-creds-result" class="status-indicator"></div></section>
    <section class="card" id="proxy-test-section"><h2>&#129514; Test Connection</h2><p class="card-desc">Test proxy connectivity by connecting to an external URL.</p><div class="form-group"><label for="proxy-test-url-input">Test URL</label><input type="text" id="proxy-test-url-input" placeholder="https://httpbin.org/get" value="https://httpbin.org/get"></div><div class="btn-row"><button id="test-proxy-btn" class="btn primary">Test Proxy</button><button id="detect-proxy-btn" class="btn secondary">Detect System Proxy</button></div><div id="proxy-test-result" class="status-indicator"></div></section>
  </div>`;
}

/** A registry provider's label (fallback = the raw id). */
export function providerLabel(id: string): string {
  return getProviderDef(id)?.label || id;
}

/** The <head> block (CSP + the stylesheet). */
function pageHeadHtml(nonce: string, cspSource: string, cssUri: vscodeLikeUri): string {
  return `<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src ${cspSource} 'unsafe-inline'; img-src ${cspSource} data:; font-src ${cspSource}; connect-src 'none';">
    <link rel="stylesheet" href="${cssUri}">
    <title>SDLC Pipeline Settings</title>
  </head>`;
}

/** The header + the 3 tabs (LLM / Server / Proxy). */
function pageHeaderHtml(): string {
  return `<header class="settings-header">
      <h1>&#9881; SDLC Pipeline Settings</h1>
      <p class="subtitle">Configure LLM provider and server connections</p>
    </header>
    <div class="tab-bar" role="tablist">
      <button class="tab-btn active" id="tab-llm" data-tab="pane-llm" role="tab" aria-selected="true">&#129302; LLM Provider</button>
      <button class="tab-btn" id="tab-server" data-tab="pane-server" role="tab" aria-selected="false">&#127760; Server Settings</button>
      <button class="tab-btn" id="tab-proxy" data-tab="pane-proxy" role="tab" aria-selected="false">&#128274; Proxy</button>
    </div>`;
}

/** Assemble the whole Settings page (SettingsPanel stays thin). */
export function settingsPageHtml(opts: {
  nonce: string; cspSource: string; cssUri: vscodeLikeUri; scriptTags: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en">
${pageHeadHtml(opts.nonce, opts.cspSource, opts.cssUri)}
<body>
    <div id="settings-root">
        ${pageHeaderHtml()}
        ${llmPaneHtml()}
        ${providerModalHtml()}
        ${serverPaneHtml()}
        ${proxyPaneHtml()}
    </div>
    ${providerMetaScript(opts.nonce)}
    ${opts.scriptTags}
</body>
</html>`;
}

/** A vscode.Uri-shaped alias (avoids importing vscode in the HTML module). */
type vscodeLikeUri = { toString(): string } | string;
