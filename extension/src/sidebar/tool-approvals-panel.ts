/**
 * Saved Tool Approvals Manager Webview — shows every persisted approval grant
 * (`workspaceState` and `globalState`) in a filterable table so users can
 * revoke a single key/scope precisely or clear all grants.
 */
import * as vscode from 'vscode';
import { SANDBOX_ALLOWED_KEYS } from '../chat-panel/sandbox-approval-store';

type Scope = 'workspace' | 'global';

interface ApprovalEntry {
  key: string;
  kind: 'MCP Tool' | 'Sandbox';
  scope: Scope;
}

function readKeys(memento: vscode.Memento): string[] {
  const raw = memento.get<unknown>(SANDBOX_ALLOWED_KEYS);
  return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : [];
}

function listEntries(context: vscode.ExtensionContext): ApprovalEntry[] {
  const ws = readKeys(context.workspaceState).map((key) => ({
    key, kind: key.startsWith('tool:') ? 'MCP Tool' as const : 'Sandbox' as const, scope: 'workspace' as const,
  }));
  const gl = readKeys(context.globalState).map((key) => ({
    key, kind: key.startsWith('tool:') ? 'MCP Tool' as const : 'Sandbox' as const, scope: 'global' as const,
  }));
  return [...ws, ...gl].sort((a, b) => a.scope.localeCompare(b.scope) || a.key.localeCompare(b.key));
}

async function removeOne(context: vscode.ExtensionContext, key: string, scope: Scope): Promise<void> {
  const memento = scope === 'workspace' ? context.workspaceState : context.globalState;
  const next = readKeys(memento).filter((k) => k !== key);
  await memento.update(SANDBOX_ALLOWED_KEYS, next.length > 0 ? next : undefined);
}

async function clearAll(context: vscode.ExtensionContext): Promise<void> {
  await context.workspaceState.update(SANDBOX_ALLOWED_KEYS, undefined);
  await context.globalState.update(SANDBOX_ALLOWED_KEYS, undefined);
}

function buildHtml(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 16px; margin: 0; }
  .bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
  .title { font-size: 15px; font-weight: 600; }
  .controls { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  input[type="search"] { background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.4)); padding: 4px 8px; border-radius: 4px; min-width: 180px; }
  button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; padding: 4px 10px; border-radius: 4px; cursor: pointer; font-size: 12px; }
  button:hover { opacity: 0.9; }
  button.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  button.danger { background: #dc2626; color: #fff; }
  button.danger:disabled { opacity: 0.45; cursor: not-allowed; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.25)); }
  th { font-weight: 600; color: var(--vscode-descriptionForeground); }
  code { font-family: var(--vscode-editor-font-family); font-size: 12px; }
  .badge { display: inline-block; padding: 2px 7px; border-radius: 10px; font-size: 11px; }
  .badge-ws { background: rgba(59,130,246,0.18); color: #60a5fa; }
  .badge-gl { background: rgba(245,158,11,0.2); color: #fbbf24; }
  .badge-kind { background: rgba(148,163,184,0.18); color: var(--vscode-foreground); }
  .empty { padding: 24px; text-align: center; color: var(--vscode-descriptionForeground); font-size: 13px; }
</style>
</head>
<body>
  <div class="bar">
    <div class="title">Saved Tool Approvals <span id="count" style="opacity:.65;font-weight:400;"></span></div>
    <div class="controls">
      <input type="search" id="filter" placeholder="Filter key or type…">
      <button data-scope="all" class="active">All</button>
      <button data-scope="workspace">Workspace</button>
      <button data-scope="global">Global</button>
      <button id="refresh">Refresh</button>
      <button id="clearAll" class="danger">Clear All</button>
    </div>
  </div>
  <table>
    <thead><tr><th>Approval Key / Flag</th><th>Type</th><th>Scope</th><th style="width:90px;">Action</th></tr></thead>
    <tbody id="rows"></tbody>
  </table>
  <div id="empty" class="empty" style="display:none;">No saved tool approvals.</div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let entries = [];
    let scopeFilter = 'all';
    const esc = (s) => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    function render() {
      const q = document.getElementById('filter').value.trim().toLowerCase();
      const filtered = entries.filter((e) => {
        if (scopeFilter !== 'all' && e.scope !== scopeFilter) return false;
        if (!q) return true;
        return e.key.toLowerCase().includes(q) || e.kind.toLowerCase().includes(q) || e.scope.toLowerCase().includes(q);
      });
      document.getElementById('count').textContent = '(' + entries.length + ')';
      document.getElementById('clearAll').disabled = entries.length === 0;
      const body = document.getElementById('rows');
      const empty = document.getElementById('empty');
      if (!filtered.length) { body.innerHTML = ''; empty.style.display = 'block'; return; }
      empty.style.display = 'none';
      body.innerHTML = filtered.map((e) =>
        '<tr><td><code>' + esc(e.key) + '</code></td>' +
        '<td><span class="badge badge-kind">' + esc(e.kind) + '</span></td>' +
        '<td><span class="badge ' + (e.scope === 'workspace' ? 'badge-ws' : 'badge-gl') + '">' + esc(e.scope) + '</span></td>' +
        '<td><button data-remove-key="' + esc(e.key) + '" data-remove-scope="' + esc(e.scope) + '">Remove</button></td></tr>'
      ).join('');
      body.querySelectorAll('[data-remove-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          vscode.postMessage({ type: 'remove', key: btn.getAttribute('data-remove-key'), scope: btn.getAttribute('data-remove-scope') });
        });
      });
    }
    document.getElementById('filter').addEventListener('input', render);
    document.getElementById('refresh').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
    document.getElementById('clearAll').addEventListener('click', () => vscode.postMessage({ type: 'clearAll' }));
    document.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        scopeFilter = btn.getAttribute('data-scope');
        document.querySelectorAll('[data-scope]').forEach((b) => b.classList.toggle('active', b === btn));
        render();
      });
    });
    window.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type === 'entries') { entries = ev.data.entries || []; render(); }
    });
    vscode.postMessage({ type: 'refresh' });
  </script>
</body>
</html>`;
}

let activePanel: vscode.WebviewPanel | undefined;

/** Opens (or reveals) the Saved Tool Approvals management table panel. */
export function openToolApprovalsPanel(context: vscode.ExtensionContext): void {
  if (activePanel) {
    activePanel.reveal(vscode.ViewColumn.Active);
    void activePanel.webview.postMessage({ type: 'entries', entries: listEntries(context) });
    return;
  }
  const panel = vscode.window.createWebviewPanel(
    'sdlcToolApprovals',
    'Saved Tool Approvals',
    vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true },
  );
  activePanel = panel;
  const nonce = String(Date.now()) + String(Math.random()).slice(2);
  panel.webview.html = buildHtml(nonce);
  const push = () => void panel.webview.postMessage({ type: 'entries', entries: listEntries(context) });
  panel.webview.onDidReceiveMessage(async (msg: { type?: string; key?: string; scope?: Scope }) => {
    if (msg.type === 'refresh') { push(); return; }
    if (msg.type === 'remove' && msg.key && (msg.scope === 'workspace' || msg.scope === 'global')) {
      await removeOne(context, msg.key, msg.scope);
      push();
      return;
    }
    if (msg.type === 'clearAll') {
      const ok = await vscode.window.showWarningMessage(
        'Clear all saved tool approvals in both workspace and global scopes?',
        { modal: true },
        'Clear All',
      );
      if (ok === 'Clear All') { await clearAll(context); push(); }
    }
  });
  panel.onDidDispose(() => { activePanel = undefined; });
}
