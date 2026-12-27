/* SA4E-483: Inline MCP Tool Policy table for Admin Portal MCPServersPage (plain JS + React.createElement). */
(function () {
  var h = React.createElement;

  function fmtTime(iso) {
    if (!iso) return '';
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return String(iso);
      return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    } catch (e) {
      return String(iso);
    }
  }

  function McpToolPolicyTable(props) {
    var serverName = props.serverName;
    var tools = props.tools || [];
    var filterText = props.filterText || '';
    var onFilterChange = props.onFilterChange;
    var api = props.api;
    var onReload = props.onReload;

    var savingState = React.useState({});
    var savingMap = savingState[0];
    var setSavingMap = savingState[1];

    var toastState = React.useState(null);
    var toast = toastState[0];
    var setToast = toastState[1];

    var showToast = function (kind, text) {
      setToast({ kind: kind, text: text });
      setTimeout(function () { setToast(function (cur) { return cur && cur.text === text ? null : cur; }); }, 4500);
    };

    var updatePolicy = function (tool, patch) {
      var toolName = typeof tool === 'string' ? tool : tool.name;
      var key = serverName + '::' + toolName;
      setSavingMap(function (prev) { var n = Object.assign({}, prev); n[key] = true; return n; });
      api('/mcp/servers/' + encodeURIComponent(serverName) + '/tools/' + encodeURIComponent(toolName) + '/policy', {
        method: 'PUT',
        body: JSON.stringify(patch),
      }).then(function (res) {
        setSavingMap(function (prev) { var n = Object.assign({}, prev); delete n[key]; return n; });
        if (!res || res.__error) {
          var errMsg = (res && res.error) ? res.error : 'Failed to save tool policy';
          showToast('error', errMsg + ' — Reverted control to previous persisted value.');
          if (onReload) onReload();
          return;
        }
        showToast('success', 'Policy saved & audited: ' + serverName + ' / ' + toolName);
        if (onReload) onReload();
      });
    };

    var visibleCount = 0, hiddenCount = 0, maskedCount = 0, alwaysCount = 0;
    tools.forEach(function (t) {
      var vis = (typeof t === 'object' && t.visibility) ? t.visibility : ((typeof t === 'object' && t.enabled === false) ? 'hidden' : 'visible');
      var m = (typeof t === 'object' && t.outputMasking) ? t.outputMasking : 'none';
      var a = (typeof t === 'object' && t.requireApproval) ? t.requireApproval : 'default';
      if (vis === 'hidden') hiddenCount++; else visibleCount++;
      if (m !== 'none') maskedCount++;
      if (a === 'always') alwaysCount++;
    });

    var q = filterText.trim().toLowerCase();
    var filtered = tools.filter(function (t) {
      var name = typeof t === 'string' ? t : t.name;
      return !q || name.toLowerCase().includes(q);
    });

    var rows = filtered.map(function (t) {
      var name = typeof t === 'string' ? t : t.name;
      var desc = typeof t === 'object' ? (t.description || '') : '';
      var vis = (typeof t === 'object' && t.visibility) ? t.visibility : ((typeof t === 'object' && t.enabled === false) ? 'hidden' : 'visible');
      var masking = (typeof t === 'object' && t.outputMasking) ? t.outputMasking : 'none';
      var approval = (typeof t === 'object' && t.requireApproval) ? t.requireApproval : 'default';
      var updatedBy = typeof t === 'object' ? t.updatedBy : null;
      var updatedAt = typeof t === 'object' ? t.updatedAt : null;
      var isDefault = typeof t === 'object' ? t.isDefault !== false : true;
      var key = serverName + '::' + name;
      var isSaving = !!savingMap[key];

      var visBtn = h('button', {
        type: 'button',
        disabled: isSaving,
        'aria-label': 'Visibility for ' + serverName + ' ' + name,
        className: 'badge ' + (vis === 'hidden' ? 'badge-red' : 'badge-green'),
        style: { border: 'none', cursor: isSaving ? 'wait' : 'pointer', padding: '4px 10px' },
        onClick: function () { updatePolicy(t, { visibility: vis === 'hidden' ? 'visible' : 'hidden' }); },
      }, vis === 'hidden' ? '○ Hidden' : '● Visible');

      var maskSel = h('select', {
        'aria-label': 'Output masking for ' + serverName + ' ' + name,
        disabled: isSaving,
        value: masking,
        onChange: function (e) { updatePolicy(t, { outputMasking: e.target.value }); },
        style: {
          padding: '4px 6px', borderRadius: 4, fontSize: 12,
          border: '1px solid ' + (masking === 'strict' ? '#c084fc' : masking === 'pii-secrets' ? '#93c5fd' : '#cbd5e1'),
          color: masking === 'strict' ? '#6b21a8' : masking === 'pii-secrets' ? '#1e40af' : '#334155',
          background: '#fff',
        },
      },
        h('option', { value: 'none' }, 'none'),
        h('option', { value: 'pii-secrets' }, 'pii-secrets'),
        h('option', { value: 'strict' }, 'strict')
      );

      var apprSel = h('select', {
        'aria-label': 'Approval policy for ' + serverName + ' ' + name,
        disabled: isSaving,
        value: approval,
        onChange: function (e) { updatePolicy(t, { requireApproval: e.target.value }); },
        style: {
          padding: '4px 6px', borderRadius: 4, fontSize: 12,
          border: '1px solid ' + (approval === 'always' ? '#fcd34d' : '#cbd5e1'),
          color: approval === 'always' ? '#92400e' : '#334155',
          background: '#fff',
        },
      },
        h('option', { value: 'default' }, 'default'),
        h('option', { value: 'always' }, 'always')
      );

      var auditCell = isSaving
        ? h('span', { style: { fontSize: 11, color: '#92400e' } }, '↻ Saving…')
        : isDefault
          ? h('div', { style: { fontSize: 11, color: '#64748b' } }, '— Default policy')
          : h('div', { style: { fontSize: 11, color: '#166534' } },
              h('div', null, '✓ Saved · ' + (updatedBy || 'admin')),
              h('div', { style: { color: '#64748b' } }, fmtTime(updatedAt) + ' · audited')
            );

      return h('tr', { key: name, style: { background: isSaving ? '#fefce8' : undefined } },
        h('td', null,
          h('div', { style: { fontFamily: 'monospace', fontWeight: 600, color: vis === 'hidden' ? '#991b1b' : '#1e293b' } }, serverName + ' / ' + name),
          desc ? h('div', { style: { fontSize: 11, color: '#64748b', maxWidth: 340 } }, desc) : null
        ),
        h('td', null, visBtn),
        h('td', null, maskSel),
        h('td', null, apprSel),
        h('td', null, auditCell)
      );
    });

    return h('div', { className: 'sub-table' },
      h('div', { style: { padding: '8px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, background: '#f8fafc', borderBottom: '1px solid #e2e8f0' } },
        h('span', { style: { fontSize: 11, color: '#475569' } }, 'Persisted in DB (not RAM toolToggles) · Every change audited via recordAudit'),
        h('span', { style: { fontSize: 11, color: '#64748b' } }, visibleCount + ' visible / ' + hiddenCount + ' hidden / ' + maskedCount + ' masked / ' + alwaysCount + ' approval: always')
      ),
      h('div', { style: { padding: '8px 12px' } },
        h('input', {
          className: 'filter-input',
          placeholder: 'Filter tools...',
          value: filterText,
          onChange: function (e) { onFilterChange(e.target.value); },
          'aria-label': 'Filter tools for ' + serverName,
        })
      ),
      h('div', { style: { overflowX: 'auto' } },
        h('table', null,
          h('thead', null,
            h('tr', null,
              h('th', null, 'Tool Name (server / tool)'),
              h('th', { style: { width: 110 } }, 'Show / Hide'),
              h('th', { style: { width: 130 } }, 'Masking'),
              h('th', { style: { width: 110 } }, 'Approval'),
              h('th', { style: { width: 170 } }, 'Save / Audit')
            )
          ),
          h('tbody', null, rows)
        )
      ),
      toast ? h('div', {
        role: toast.kind === 'error' ? 'alert' : 'status',
        style: {
          position: 'fixed', bottom: 20, right: 20, zIndex: 9999,
          background: toast.kind === 'error' ? '#fef2f2' : '#f0fdf4',
          border: '1px solid ' + (toast.kind === 'error' ? '#fca5a5' : '#86efac'),
          color: toast.kind === 'error' ? '#991b1b' : '#166534',
          padding: '10px 16px', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
          fontSize: 13, display: 'flex', alignItems: 'center', gap: 10, maxWidth: 440,
        },
      },
        h('span', null, toast.text),
        h('button', { type: 'button', className: 'btn btn-sm btn-outline', onClick: function () { setToast(null); } }, '✕')
      ) : null
    );
  }

  window.McpToolPolicyTable = McpToolPolicyTable;
})();
