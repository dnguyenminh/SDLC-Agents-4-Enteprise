/**
 * HTML template builder for the VS Code Tools & Approvals Manager webview (SA4E-483).
 * SEC-483-06: CSPRNG CSP nonce + `esc()` escapes `'`.
 * Adds inline per-row Allow/Deny/Ask selector and dispatcher child-tool hint.
 */
import * as crypto from 'crypto';

/** Generate a cryptographically strong CSP nonce. */
export function generateCspNonce(): string {
  return crypto.randomBytes(16).toString('base64');
}

/** Escape HTML special characters including single quotes (SEC-483-06). */
export function escHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildToolApprovalsHtml(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 16px; margin: 0; }
  .header { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
  .title { font-size: 15px; font-weight: 600; }
  .sync-pill { font-size: 11px; padding: 3px 9px; border-radius: 10px; }
  .sync-ok { background: #14532d; color: #86efac; } .sync-off { background: #422006; color: #fde68a; } .sync-busy { background: #1e3a5f; color: #93c5fd; }
  .banner { background: rgba(245,158,11,0.14); border: 1px solid rgba(245,158,11,0.4); color: #fde68a; padding: 8px 12px; border-radius: 4px; font-size: 12px; margin-bottom: 10px; }
  .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
  .controls { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  input[type="search"], select { background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.4)); padding: 3px 6px; border-radius: 4px; font-size: 11px; }
  input[type="search"] { padding: 4px 8px; min-width: 210px; font-size: 12px; }
  button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; padding: 4px 9px; border-radius: 4px; cursor: pointer; font-size: 12px; }
  button:hover:not(:disabled) { opacity: 0.9; } button.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  button.danger { background: #dc2626; color: #fff; } button.danger:disabled { opacity: 0.45; cursor: not-allowed; }
  .act-row { display: flex; gap: 4px; align-items: center; } .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.25)); vertical-align: top; }
  th { font-weight: 600; color: var(--vscode-descriptionForeground); } code { font-family: var(--vscode-editor-font-family); font-size: 12px; }
  .hidden-name { color: #f87171; } .sub { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 2px; }
  .dsp-note { font-size: 11px; color: #7dd3fc; margin-top: 3px; } .params { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 3px; font-family: var(--vscode-editor-font-family); }
  .badges { display: flex; flex-wrap: wrap; gap: 4px; } .badge { display: inline-block; padding: 2px 7px; border-radius: 10px; font-size: 11px; white-space: nowrap; }
  .badge-ws { background: rgba(59,130,246,0.18); color: #60a5fa; } .badge-gl { background: rgba(245,158,11,0.20); color: #fbbf24; }
  .badge-kind { background: rgba(148,163,184,0.18); color: var(--vscode-foreground); } .badge-ask { background: rgba(148,163,184,0.14); color: var(--vscode-descriptionForeground); }
  .badge-vis { background: rgba(34,197,94,0.18); color: #86efac; } .badge-hid { background: rgba(239,68,68,0.22); color: #fca5a5; }
  .badge-msk { background: rgba(59,130,246,0.20); color: #93c5fd; } .badge-str { background: rgba(168,85,247,0.22); color: #d8b4fe; }
  .badge-apr { background: rgba(245,158,11,0.22); color: #fcd34d; } .badge-dsp { background: rgba(14,165,233,0.22); color: #7dd3fc; }
  .empty { padding: 24px; text-align: center; color: var(--vscode-descriptionForeground); font-size: 13px; }
</style>
</head>
<body>
  <div class="header">
    <div class="title">Tools &amp; Approvals <span id="counts" style="opacity:.7;font-weight:400;font-size:12px;"></span></div>
    <span id="syncPill" class="sync-pill sync-busy">↻ Refreshing policies…</span>
  </div>
  <div id="offlineBanner" class="banner" role="status" aria-live="polite" style="display:none;"></div>
  <div class="toolbar">
    <div class="controls" role="group" aria-label="Filter tools by approval or policy state">
      <input type="search" id="filter" aria-label="Filter tool, key, type, or policy" placeholder="Filter tool, key, type, or policy…">
      <button data-pill="all" class="active" aria-pressed="true">All</button>
      <button data-pill="saved" aria-pressed="false">Saved only</button>
      <button data-pill="workspace" aria-pressed="false">Workspace</button>
      <button data-pill="global" aria-pressed="false">Global</button>
      <button data-pill="hidden" aria-pressed="false">Hidden by server</button>
    </div>
    <div class="controls">
      <button id="refresh">Refresh</button>
      <button id="clearAll" class="danger" disabled>Clear All</button>
    </div>
  </div>
  <div class="table-wrap">
    <table>
      <thead><tr><th>Tool / Approval Key</th><th>Type</th><th>Approval Status</th><th>Backend Policy</th><th style="width:168px;">Actions</th></tr></thead>
      <tbody id="rows"></tbody>
    </table>
  </div>
  <div id="empty" class="empty" style="display:none;">Loading tool catalog and backend policies…</div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let entries = [];
    let pill = 'all';
    const esc = (s) => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
    function policyBadges(e) {
      if (e.kind === 'Built-in') {
        const guarded = ['read', 'grep', 'find', 'ls', 'edit', 'write'].includes(e.displayName);
        return guarded ? '<div class="badges"><span class="badge badge-vis">Local</span><span class="badge badge-msk">Guardrail: path-block + pii-secrets</span></div>' : '<span class="badge badge-ask">Local built-in</span>';
      }
      if (e.kind === 'Sandbox' || !e.policy) return '<span class="badge badge-ask">' + (e.kind === 'Sandbox' ? 'Local only (N/A)' : 'Policy unknown') + '</span>';
      const b = [e.policy.visibility === 'hidden' ? '<span class="badge badge-hid">Hidden</span>' : '<span class="badge badge-vis">Visible</span>'];
      if (e.policy.outputMasking === 'pii-secrets') b.push('<span class="badge badge-msk">Masked: pii-secrets</span>');
      if (e.policy.outputMasking === 'strict') b.push('<span class="badge badge-str">Masked: strict</span>');
      if (e.policy.requireApproval === 'always') b.push('<span class="badge badge-apr">Approval: always</span>');
      return '<div class="badges">' + b.join('') + '</div>';
    }
    function statusBadge(e) {
      if (e.saved && e.decision === 'deny') return '<span class="badge badge-hid">' + esc(e.approvalStatus) + '</span>';
      if (e.serverOverrideAlways) return '<span class="badge badge-apr" title="Overridden by server policy: Approval always required">Prompted (server override)</span>';
      if (e.saved && e.scope === 'workspace') return '<span class="badge badge-ws">Always Allow (workspace)</span>';
      if (e.saved && e.scope === 'global') return '<span class="badge badge-gl">Always Allow (global)</span>';
      return '<span class="badge badge-ask">Ask (default)</span>';
    }
    function actionValue(e) {
      if (!e.saved) return 'ask';
      return (e.decision === 'deny' ? 'deny-' : 'allow-') + (e.scope === 'workspace' ? 'ws' : 'global');
    }
    function actionCell(e) {
      const val = actionValue(e);
      const lockAllow = e.policy && (e.policy.visibility === 'hidden' || e.policy.requireApproval === 'always');
      const dis = lockAllow ? ' disabled' : '';
      const sel = '<select data-set-key="' + esc(e.key) + '" data-set-kind="' + esc(e.kind) + '">'
        + '<option value="ask"' + (val === 'ask' ? ' selected' : '') + '>Ask (default)</option>'
        + '<option value="allow-ws"' + (val === 'allow-ws' ? ' selected' : '') + dis + '>Allow (WS)</option>'
        + '<option value="allow-global"' + (val === 'allow-global' ? ' selected' : '') + dis + '>Allow (Global)</option>'
        + '<option value="deny-ws"' + (val === 'deny-ws' ? ' selected' : '') + '>Deny (WS)</option>'
        + '<option value="deny-global"' + (val === 'deny-global' ? ' selected' : '') + '>Deny (Global)</option></select>';
      const rm = e.saved ? '<button title="Remove this saved rule" data-remove-key="' + esc(e.key) + '" data-remove-scope="' + esc(e.scope) + '" data-remove-decision="' + esc(e.decision || 'allow') + '">✕</button>' : '';
      return '<div class="act-row">' + sel + rm + '</div>';
    }
    function render() {
      const q = document.getElementById('filter').value.trim().toLowerCase();
      const savedCount = entries.filter((e) => e.saved).length;
      const deniedCount = entries.filter((e) => e.saved && e.decision === 'deny').length;
      const hiddenCount = entries.filter((e) => e.policy && e.policy.visibility === 'hidden').length;
      document.getElementById('counts').textContent = '(' + entries.length + ' total · ' + savedCount + ' saved · ' + deniedCount + ' denied · ' + hiddenCount + ' hidden)';
      document.getElementById('clearAll').disabled = savedCount === 0;
      const filtered = entries.filter((e) => {
        if (pill === 'saved' && !e.saved) return false;
        if (pill === 'workspace' && e.scope !== 'workspace') return false;
        if (pill === 'global' && e.scope !== 'global') return false;
        if (pill === 'hidden' && !(e.policy && e.policy.visibility === 'hidden')) return false;
        if (!q) return true;
        const hay = [e.key, e.displayName, e.kind, e.approvalStatus, e.serverId || '', e.parametersSummary || '', e.isDispatcher ? 'dispatcher' : '', e.policy ? (e.policy.visibility + ' ' + e.policy.outputMasking + ' ' + e.policy.requireApproval) : ''].join(' ').toLowerCase();
        return hay.includes(q);
      });
      const body = document.getElementById('rows');
      const empty = document.getElementById('empty');
      if (!filtered.length) {
        body.innerHTML = ''; empty.style.display = 'block';
        empty.innerHTML = pill === 'saved' && savedCount === 0 ? 'No saved tool rules yet.' : 'No tools match the current filter. <button id="resetBtn">Reset Filters</button>';
        const rb = document.getElementById('resetBtn');
        if (rb) rb.addEventListener('click', () => { document.getElementById('filter').value = ''; pill = 'all'; syncPills(); render(); });
        return;
      }
      empty.style.display = 'none';
      body.innerHTML = filtered.map((e) => {
        const hid = e.policy && e.policy.visibility === 'hidden';
        const dsp = e.isDispatcher ? ' <span class="badge badge-dsp">Dispatcher</span>' : '';
        const dspNote = e.isDispatcher ? '<div class="dsp-note">Child tools are governed by their own rows below — rules on a child tool also apply through this dispatcher.</div>' : '';
        const paramsLine = e.parametersSummary ? '<div class="params">params: ' + esc(e.parametersSummary) + '</div>' : '';
        const titleAttr = e.description ? ' title="' + esc(e.description) + '"' : '';
        return '<tr><td' + titleAttr + '><code class="' + (hid ? 'hidden-name' : '') + '">' + esc(e.key) + '</code>' + dsp + '<div class="sub">' + esc(e.source) + '</div>' + paramsLine + dspNote + '</td>'
          + '<td><span class="badge badge-kind">' + esc(e.kind) + '</span></td>'
          + '<td>' + statusBadge(e) + '</td><td>' + policyBadges(e) + '</td><td>' + actionCell(e) + '</td></tr>';
      }).join('');
      body.querySelectorAll('[data-set-key]').forEach((el) => el.addEventListener('change', () => {
        vscode.postMessage({ type: 'setPolicy', key: el.getAttribute('data-set-key'), kind: el.getAttribute('data-set-kind'), action: el.value });
      }));
      body.querySelectorAll('[data-remove-key]').forEach((btn) => btn.addEventListener('click', () => {
        vscode.postMessage({ type: 'remove', key: btn.getAttribute('data-remove-key'), scope: btn.getAttribute('data-remove-scope'), decision: btn.getAttribute('data-remove-decision') });
      }));
    }
    function syncPills() {
      document.querySelectorAll('[data-pill]').forEach((b) => { const a = b.getAttribute('data-pill') === pill; b.classList.toggle('active', a); b.setAttribute('aria-pressed', a ? 'true' : 'false'); });
    }
    document.getElementById('filter').addEventListener('input', render);
    document.getElementById('refresh').addEventListener('click', () => { const sp = document.getElementById('syncPill'); sp.className = 'sync-pill sync-busy'; sp.textContent = '↻ Refreshing policies…'; vscode.postMessage({ type: 'refresh' }); });
    document.getElementById('clearAll').addEventListener('click', () => vscode.postMessage({ type: 'clearAll' }));
    document.querySelectorAll('[data-pill]').forEach((btn) => btn.addEventListener('click', () => { pill = btn.getAttribute('data-pill'); syncPills(); render(); }));
    window.addEventListener('message', (ev) => {
      const d = ev.data; if (!d || d.type !== 'catalog') return;
      entries = d.entries || [];
      const sp = document.getElementById('syncPill'); const bn = document.getElementById('offlineBanner');
      if (d.syncStatus === 'synced') {
        const ts = d.syncedAt ? new Date(d.syncedAt).toTimeString().slice(0, 8) : '';
        sp.className = 'sync-pill sync-ok'; sp.textContent = '● Backend policy synced' + (ts ? ' · ' + ts : ''); bn.style.display = 'none';
      } else {
        sp.className = 'sync-pill sync-off'; sp.textContent = '⚠ Offline — local catalog only';
        bn.style.display = 'block'; bn.textContent = 'Live backend catalog unavailable (' + (d.error || 'offline') + '). Showing local TOOLS and saved Memento rules.';
      }
      render();
    });
    vscode.postMessage({ type: 'refresh' });
  </script>
</body>
</html>`;
}
