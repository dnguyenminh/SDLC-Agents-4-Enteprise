/**
 * SA4E-481: Active Refs dialogs & helpers (plain JS + React.createElement).
 * Follows UI-SPEC.md §5–§8 and migrations-dialogs.js conventions.
 * All dynamic text renders via React text nodes (no dangerouslySetInnerHTML).
 */
(function () {
  const h = React.createElement;
  const { useState, useEffect, useCallback, useRef } = React;
  const MUTED = { fontSize: 12, color: '#64748b' };
  const MONO = { fontFamily: "'Courier New', ui-monospace, monospace", fontSize: 12 };
  const SAFETY_TEXT = 'Personal notes (ref_name IS NULL) are never touched.';

  const TIER_META = {
    'git-remote': { cls: 'badge-green', icon: '✔', label: 'git-remote · Verified' },
    'client-git': { cls: 'badge-yellow', icon: '◐', label: 'client-git · Client Evidence' },
    'manual-override': { cls: 'badge-red', icon: '⚠', label: 'manual-override · Unverified' },
  };

  function makeIdempotencyKey() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'ref-' + Date.now() + '-' + Math.random().toString(16).slice(2, 10);
  }
  function getRefsBase() { return (window.__MCP_BASE || '') + '/api/kb/refs'; }
  function parseError(d, fallbackCode) {
    const e = d && d.error;
    if (e && typeof e === 'object') return { code: e.code || fallbackCode, message: e.message || 'Request failed' };
    return { code: typeof e === 'string' ? e : fallbackCode, message: (d && d.message) || 'Request failed' };
  }
  function refsFetch(path, opts, projectId) {
    const token = localStorage.getItem('admin_token') || '';
    const hdrs = Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}, projectId ? { 'X-Project-Id': projectId } : {}, (opts && opts.headers) || {});
    return fetch(getRefsBase() + path, Object.assign({}, opts, { headers: hdrs })).then(async (r) => {
      const data = await r.json().catch(() => null);
      if (r.status === 401) {
        localStorage.removeItem('admin_token'); localStorage.removeItem('admin_user');
        if (window.__onAuthExpired) window.__onAuthExpired();
        return { __error: true, status: 401, code: 'KB_FINALIZE_UNAUTHORIZED', message: 'Session expired.' };
      }
      if (!r.ok) return Object.assign({ __error: true, status: r.status }, parseError(data, 'HTTP_' + r.status));
      return data;
    }).catch((err) => ({ __error: true, status: 0, code: 'NETWORK_ERROR', message: String(err && err.message || err) }));
  }

  function ErrorBox({ error }) {
    if (!error) return null;
    return h('div', { className: 'modal-error', role: 'alert' },
      h('strong', null, error.code || 'ERROR'), ' — ', error.message || 'Request failed');
  }

  function TierBadge({ verificationSource, mergeStatus }) {
    const key = mergeStatus === 'unverified' ? 'manual-override' : (verificationSource || 'manual-override');
    const meta = TIER_META[key] || { cls: 'badge-blue', icon: '○', label: 'Pending check' };
    return h('span', { className: 'badge ' + meta.cls }, meta.icon + ' ' + meta.label);
  }

  function KpiTile({ label, value, color }) {
    return h('div', { style: { background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: '8px 10px', textAlign: 'center' } },
      h('div', { style: { fontSize: 18, fontWeight: 700, color: color || '#1e293b' } }, value),
      h('div', { style: { fontSize: 11, color: '#64748b' } }, label));
  }

  function DryRunPreview({ loading, data }) {
    const v = (k) => (loading ? '…' : (data && data[k] !== undefined && data[k] !== null ? String(data[k]) : '—'));
    return h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, marginBottom: 12 }, 'aria-live': 'polite' },
      h(KpiTile, { label: 'Promote', value: v('promoteCount'), color: '#1e40af' }),
      h(KpiTile, { label: 'Supersede', value: v('supersedeCount'), color: '#92400e' }),
      h(KpiTile, { label: 'Archive', value: v('archiveCount'), color: '#991b1b' }),
      h(KpiTile, { label: 'Snapshots', value: v('obsoleteSnapshotCount'), color: '#6b21a8' }));
  }

  function safePrLink(url) {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return url || '—';
    return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', style: { color: '#2563eb' } }, url);
  }

  function EvidenceBox({ source, evidence }) {
    const ev = evidence || {};
    const sha = ev.mergeCommitSha ? String(ev.mergeCommitSha) : '';
    const row = (k, val, title) => h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 8 } },
      h('span', { style: { color: '#64748b' } }, k), h('span', { title: title || undefined, style: { wordBreak: 'break-all', textAlign: 'right' } }, val));
    return h('div', { style: Object.assign({}, MONO, { background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 6, padding: 8, marginTop: 8 }) },
      row('source', source || '—'),
      row('commit', sha ? sha.slice(0, 12) : '—', sha),
      row('mergedAt', ev.mergedAt || '—'),
      row('prUrl', safePrLink(ev.prUrl)),
      row('checkedBy', ev.checkedBy || '—'));
  }

  function SuccessSummary({ result, onClose }) {
    const ret = result.snapshotRetention || {};
    return h('div', { 'aria-live': 'polite' },
      h('div', { className: 'badge badge-green', style: { marginBottom: 10 } }, '✔ Promote & Clean completed'),
      result.idempotentReplay && h('span', { className: 'badge badge-purple', style: { marginLeft: 8 } }, 'Idempotent replay'),
      h('div', { style: { fontSize: 13, marginBottom: 8 } }, 'Audit ID: ', h('code', { style: MONO }, String(result.auditId ?? '—'))),
      h('div', { style: MUTED }, 'Promoted: ' + result.promoteCount + ' · Superseded: ' + result.supersedeCount + ' · Archived: ' + result.archiveCount),
      ret.status && h('div', { style: { marginTop: 8 } },
        h('span', { className: 'badge ' + (ret.status === 'warning' ? 'badge-yellow' : 'badge-green') },
          'Snapshot retention: ' + ret.status + (ret.deletedSnapshots != null ? ' (' + ret.deletedSnapshots + ')' : ''))),
      h('div', { style: { display: 'flex', justifyContent: 'flex-end', marginTop: 14 } },
        h('button', { className: 'btn btn-primary', type: 'button', onClick: onClose }, 'Close')));
  }

  function UnverifiedGate({ refName, typedRef, onChange }) {
    const mismatch = typedRef.length > 0 && typedRef !== refName;
    return h('div', { style: { marginTop: 10 } },
      h('label', { htmlFor: 'exact-ref-input', style: { display: 'block', fontSize: 12, fontWeight: 600, color: '#991b1b', marginBottom: 4 } },
        'Type exact branch name to confirm (case-sensitive): ', h('code', { style: MONO }, refName)),
      h('input', {
        id: 'exact-ref-input', className: 'input', type: 'text', value: typedRef,
        autoComplete: 'off', spellCheck: false, 'aria-invalid': mismatch ? 'true' : 'false',
        style: Object.assign({}, MONO, { marginBottom: 4 }), onChange: (e) => onChange(e.target.value),
      }),
      mismatch && h('div', { style: { fontSize: 11, color: '#dc2626' } }, 'Must match exact ref name with no extra spaces.'));
  }

  function PromoteCleanBody(p) {
    if (p.success) return h(SuccessSummary, { result: p.success, onClose: p.onClose });
    const unverified = p.unverified;
    return h('div', null,
      h(ErrorBox, { error: p.error }),
      h(DryRunPreview, { loading: p.previewLoading, data: p.preview }),
      p.preview && h('div', { style: { marginBottom: 10 } },
        h(TierBadge, { verificationSource: p.preview.verificationSource, mergeStatus: unverified ? 'unverified' : p.preview.mergeStatus }),
        unverified && h('div', { className: 'modal-error', style: { marginTop: 8, marginBottom: 0 } },
          'Merge could not be verified by git-remote or client-git. Proceeding sends override=true and records manual-override in the immutable audit log.'),
        h(EvidenceBox, { source: unverified ? 'manual-override' : p.preview.verificationSource, evidence: p.preview.evidence })),
      h('div', { id: 'promote-clean-safety', style: { background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', borderRadius: 6, padding: '8px 10px', fontSize: 12, margin: '10px 0' } }, SAFETY_TEXT),
      h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: p.locked ? 'not-allowed' : 'pointer' } },
        h('input', { type: 'checkbox', checked: p.checked, disabled: p.locked || p.executing, onChange: (e) => p.setChecked(e.target.checked) }),
        'I confirm this branch has been merged into ' + p.mergedInto + '.'),
      unverified && h(UnverifiedGate, { refName: p.refName, typedRef: p.typedRef, onChange: p.setTypedRef }));
  }

  function PromoteCleanDialog({ projectId, refItem, mergedInto, onDone, onClose }) {
    const refName = refItem.refName;
    const closeRef = useRef(null);
    const [preview, setPreview] = useState(null);
    const [previewLoading, setPreviewLoading] = useState(true);
    const [error, setError] = useState(null);
    const [locked, setLocked] = useState(false);
    const [checked, setChecked] = useState(false);
    const [typedRef, setTypedRef] = useState('');
    const [unverified, setUnverified] = useState(false);
    const [executing, setExecuting] = useState(false);
    const [success, setSuccess] = useState(null);

    const runPreview = useCallback(async () => {
      setPreviewLoading(true);
      const res = await refsFetch('/finalize', { method: 'POST', body: JSON.stringify({ projectId, refName, mergedInto, dryRun: true, triggerSource: 'admin-ui' }) }, projectId);
      setPreviewLoading(false);
      if (!res || res.__error) {
        if (res && res.status === 403) setLocked(true);
        setError(res && res.status === 403 ? { code: res.code, message: 'You do not have permission to finalize this branch.' } : res);
        return;
      }
      setPreview(res); setUnverified(res.mergeStatus === 'unverified');
    }, [projectId, refName, mergedInto]);
    useEffect(() => {
      runPreview(); if (closeRef.current) closeRef.current.focus();
      const onKey = (e) => { if (e.key === 'Escape' && !executing) onClose(); };
      window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
    }, [runPreview, onClose, executing]);
    const onConfirm = async () => {
      setExecuting(true); setError(null);
      const res = await refsFetch('/finalize', { method: 'POST', headers: { 'Idempotency-Key': makeIdempotencyKey() }, body: JSON.stringify({ projectId, refName, mergedInto, dryRun: false, override: unverified, triggerSource: 'admin-ui' }) }, projectId);
      setExecuting(false);
      if (!res || res.__error) {
        if (res && res.status === 403) setLocked(true);
        if (res && res.status === 409 && res.code === 'KB_MERGE_NOT_VERIFIED') setUnverified(true);
        setError(res); return;
      }
      setSuccess(res); if (onDone) onDone(res);
    };

    const canConfirm = !previewLoading && !locked && !!preview && checked && (!unverified || typedRef === refName) && !executing;
    return h('div', { className: 'modal-overlay' },
      h('div', { className: 'modal-content', style: { width: 520, maxWidth: '92vw' }, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'promote-clean-title', 'aria-describedby': 'promote-clean-safety' },
        h('div', { className: 'modal-header' },
          h('h3', { id: 'promote-clean-title' }, 'Promote & Clean — ' + refName + ' → ' + mergedInto),
          h('button', { ref: closeRef, className: 'modal-close', type: 'button', disabled: executing, 'aria-label': 'Close dialog', onClick: onClose }, '✕')),
        h('div', { className: 'modal-body' },
          h(PromoteCleanBody, { success, onClose, error, previewLoading, preview, unverified, refName, mergedInto, locked, executing, checked, setChecked, typedRef, setTypedRef })),
        !success && h('div', { className: 'modal-footer' },
          h('button', { className: 'btn btn-outline', type: 'button', disabled: executing, onClick: onClose }, 'Cancel'),
          h('button', { className: 'btn ' + (unverified ? 'btn-danger' : 'btn-primary'), type: 'button', disabled: !canConfirm, onClick: onConfirm },
            executing ? 'Promoting…' : 'Promote & Clean'))));
  }

  window.ActiveRefsDialogs = { TierBadge, ErrorBox, DryRunPreview, EvidenceBox, PromoteCleanDialog, refsFetch, makeIdempotencyKey };
})();
