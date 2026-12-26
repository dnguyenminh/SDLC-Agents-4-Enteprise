/**
 * SA4E-481: Active Refs tab ("Promote & Clean") inside KB Management.
 * Plain JS + React.createElement (no JSX), matching migrations-page.js conventions.
 * Calls GET {basePath}/api/kb/refs/active directly using existing admin_token storage.
 */
(function () {
  const h = React.createElement;
  const { useState, useEffect, useCallback, useRef } = React;
  const D = window.ActiveRefsDialogs;
  const MUTED = { fontSize: 12, color: '#64748b' };
  const MONO = { fontFamily: "'Courier New', ui-monospace, monospace", fontSize: 13 };
  const LIST_BADGE = {
    'git-remote': { cls: 'badge-green', icon: '✔', label: 'git-remote' },
    'client-git': { cls: 'badge-yellow', icon: '◐', label: 'client-git' },
    'merged': { cls: 'badge-green', icon: '✔', label: 'merged' },
    'unverified': { cls: 'badge-red', icon: '⚠', label: 'unverified' },
  };

  function getActiveProjectId() {
    const p = new URLSearchParams(window.location.search).get('projectId');
    return p || localStorage.getItem('admin_projectId') || '';
  }

  function getCurrentUser() {
    try { return JSON.parse(localStorage.getItem('admin_user') || '{}'); } catch { return {}; }
  }

  function canManageRef(user, item) {
    const perms = Array.isArray(user.permissions) ? user.permissions : [];
    if (perms.includes('KB_MANAGE') || perms.includes('RBAC_MANAGE')) return true;
    const uid = user.userId || user.id || user.username;
    return Boolean(uid && item.owner && String(item.owner) === String(uid));
  }

  function ListVerifyBadge({ status }) {
    const meta = LIST_BADGE[status] || { cls: 'badge-blue', icon: '○', label: 'Check on open' };
    return h('span', { className: 'badge ' + meta.cls }, meta.icon + ' ' + meta.label);
  }

  function SummaryBar({ refs }) {
    const ws = refs.reduce((s, r) => s + (Number(r.workspaceEntryCount) || 0), 0);
    const pj = refs.reduce((s, r) => s + (Number(r.projectEntryCount) || 0), 0);
    return h('div', { className: 'card', style: { display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 13 } },
      h('span', null, 'Active Refs: ', h('strong', null, String(refs.length))),
      h('span', null, 'WORKSPACE: ', h('strong', null, String(ws))),
      h('span', null, 'PROJECT: ', h('strong', null, String(pj))),
      h('span', { style: MUTED }, 'Grace period: 7 days'));
  }

  function ActiveRefRow({ item, allowed, onOpen }) {
    const archived = Number(item.archivedCount) || 0;
    const updated = item.lastUpdatedAt ? new Date(item.lastUpdatedAt).toLocaleString() : '—';
    return h('tr', null,
      h('td', null, h('code', { style: MONO }, item.refName),
        item.owner && h('div', { style: { fontSize: 11, color: '#64748b' } }, 'owner: ' + item.owner)),
      h('td', null, String(item.workspaceEntryCount ?? 0)),
      h('td', null, item.projectEntryCount !== undefined ? String(item.projectEntryCount) : '—',
        archived > 0 && h('span', { className: 'badge badge-purple', style: { marginLeft: 6 } }, archived + ' archived')),
      h('td', { style: MUTED }, updated),
      h('td', null, h(ListVerifyBadge, { status: item.mergeVerificationStatus })),
      h('td', null, h('button', {
        className: 'btn btn-sm btn-primary', type: 'button', disabled: !allowed,
        title: allowed ? '' : 'Requires branch owner or KB_MANAGE permission',
        onClick: (e) => onOpen(item, e.currentTarget),
      }, 'Promote & Clean')));
  }

  function SkeletonRows() {
    return [0, 1, 2].map((i) => h('tr', { key: 'sk-' + i },
      h('td', { colSpan: 6, style: { color: '#94a3b8', fontSize: 12 } }, 'Loading active refs…')));
  }

  function ActiveRefsTable({ refs, loading, user, onOpen }) {
    const cols = ['ref_name', 'WORKSPACE', 'PROJECT', 'Last updated', 'Merge Verify', 'Action'];
    return h('div', { className: 'card', style: { overflowX: 'auto' } },
      h('table', null,
        h('thead', null, h('tr', null, cols.map((c) => h('th', { key: c }, c)))),
        h('tbody', null,
          loading ? h(SkeletonRows) : refs.length === 0
            ? h('tr', null, h('td', { colSpan: 6, style: { textAlign: 'center', color: '#94a3b8' } }, 'No active feature-branch refs for this project.'))
            : refs.map((r) => h(ActiveRefRow, { key: r.refName, item: r, allowed: canManageRef(user, r), onOpen })))));
  }

  function Toolbar({ filter, setFilter, includeArchived, setIncludeArchived, loading, onRefresh }) {
    return h('div', { className: 'toolbar', style: { flexWrap: 'wrap' } },
      h('input', {
        className: 'filter-input', style: { marginBottom: 0 }, placeholder: 'Filter by ref_name or owner…',
        value: filter, onChange: (e) => setFilter(e.target.value),
      }),
      h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' } },
        h('input', { type: 'checkbox', checked: includeArchived, disabled: loading, onChange: (e) => setIncludeArchived(e.target.checked) }),
        'Include archived'),
      h('button', { className: 'btn btn-sm btn-outline', type: 'button', disabled: loading, onClick: onRefresh }, 'Refresh'));
  }

  function ActiveRefsPage() {
    const [projectId, setProjectId] = useState(getActiveProjectId);
    const [refs, setRefs] = useState([]);
    const [includeArchived, setIncludeArchived] = useState(false);
    const [filter, setFilter] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [selected, setSelected] = useState(null);
    const triggerBtnRef = useRef(null);
    const user = getCurrentUser();

    const load = useCallback(async (pid, incl) => {
      const target = pid || getActiveProjectId();
      setProjectId(target);
      if (!target) { setRefs([]); setError({ code: 'PROJECT_REQUIRED', message: 'Select a project scope from the sidebar first.' }); return; }
      setLoading(true);
      const res = await D.refsFetch('/active?projectId=' + encodeURIComponent(target) + '&includeArchived=' + String(incl) + '&limit=100', {}, target);
      setLoading(false);
      if (!res || res.__error) { setError(res); return; }
      setError(null);
      setRefs(Array.isArray(res.refs) ? res.refs : []);
    }, []);

    useEffect(() => { load(projectId, includeArchived); }, [load, projectId, includeArchived]);

    const q = filter.trim().toLowerCase();
    const visible = q ? refs.filter((r) => String(r.refName).toLowerCase().includes(q) || String(r.owner || '').toLowerCase().includes(q)) : refs;
    const onOpen = (item, btn) => { triggerBtnRef.current = btn; setSelected(item); };
    const onClose = () => { setSelected(null); if (triggerBtnRef.current) triggerBtnRef.current.focus(); };

    return h('div', null,
      h(Toolbar, { filter, setFilter, includeArchived, setIncludeArchived, loading, onRefresh: () => load(getActiveProjectId(), includeArchived) }),
      h('div', { style: { background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', borderRadius: 6, padding: '8px 12px', fontSize: 12, marginBottom: 12 } },
        'Personal notes (ref_name IS NULL) are excluded from this list and are never touched by Promote & Clean.'),
      error && h('div', { style: { marginBottom: 12 } },
        h(D.ErrorBox, { error }),
        h('button', { className: 'btn btn-sm btn-outline', type: 'button', onClick: () => load(getActiveProjectId(), includeArchived) }, 'Retry')),
      h(ActiveRefsTable, { refs: visible, loading, user, onOpen }),
      h(SummaryBar, { refs }),
      selected && h(D.PromoteCleanDialog, {
        projectId, refItem: selected, mergedInto: 'main',
        onDone: () => load(projectId, includeArchived), onClose,
      }));
  }

  window.ActiveRefsPage = ActiveRefsPage;
})();
