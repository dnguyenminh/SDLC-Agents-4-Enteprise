/**
 * SA4E-479 — the Migrations console page (TDD checklist item 9, TDD 10). Plain JS
 * (React.createElement), loaded after migrations-dialogs.js and before the inline SPA script.
 * It reuses the SPA's `api()` helper (resolved at call time) and its `admin_token` localStorage
 * key — no new storage. On load it fetches the list AND the in-flight job (`activeJob`), so a
 * reload resumes progress; while a job runs it polls `GET /jobs/:id` every 2 s (TDD D11).
 * Mutating calls carry the `X-SA4E-Admin-Action: migrations` header (TDD D10).
 */
(function () {
  const h = React.createElement;
  const { useState, useEffect, useCallback } = React;
  const D = window.MigrationsDialogs;

  const POST = (body) => ({ method: 'POST', headers: { 'X-SA4E-Admin-Action': 'migrations' }, body: JSON.stringify(body || {}) });
  const TERMINAL = ['succeeded', 'failed', 'cancelled', 'interrupted'];
  const MUTED = { fontSize: 12, color: '#64748b' };

  function TargetBanner({ target, setting }) {
    return h('div', { className: 'card' },
      h('h3', null, 'Target'),
      h('div', { style: { fontSize: 13 } },
        h('strong', null, target.database), ' · ', target.engine, ' · pgvector: ', target.pgvector || 'not applicable',
        ' · ', target.isProduction ? h('span', { className: 'badge badge-red' }, 'PRODUCTION') : h('span', { className: 'badge badge-green' }, 'dev/UAT'),
        ' · UI prod migrations: ', setting.allowUiProdMigrations ? 'allowed' : 'blocked'));
  }

  function fmtBytes(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }

  function BackupPanel({ backup, busy, onTrigger, onRecord, onDelete }) {
    if (!backup) return null;
    const history = Array.isArray(backup.history) && backup.history.length > 0 ? backup.history : (backup.latest ? [backup.latest] : []);
    const diskNames = new Set((Array.isArray(backup.availableFiles) ? backup.availableFiles : []).map((f) => f.fileName));
    return h('div', { className: 'card' },
      h('h3', null, 'Backup'),
      h('div', { style: MUTED },
        h('div', null, backup.canTrigger ? 'pg_dump is usable — the server can create backups.' : 'Automatic backup unavailable: ' + (backup.reason || 'unknown reason')),
        backup.backupDir && h('div', { style: { marginTop: 2 } }, 'Folder: ', h('code', null, backup.backupDir)),
        backup.latest
          ? h('div', { style: { marginTop: 2 } },
            'Latest: ', h('strong', null, backup.latest.fileName),
            ' · ', fmtBytes(backup.latest.sizeBytes),
            ' · ', backup.latest.mode,
            ' · ', new Date(backup.latest.takenAt).toLocaleString(),
            backup.latest.sha256 ? ' · sha256 ' + backup.latest.sha256.slice(0, 12) + '…' : '')
          : h('div', { style: { marginTop: 2 } }, 'No backup recorded for this database.')),
      h('div', { style: { display: 'flex', gap: 8, marginTop: 8 } },
        h('button', { className: 'btn btn-sm btn-primary', disabled: !backup.canTrigger || busy, onClick: onTrigger }, 'Create backup'),
        h('button', { className: 'btn btn-sm btn-outline', disabled: busy, onClick: onRecord }, 'Record backup')),
      history.length > 0 && h('table', { style: { marginTop: 10, fontSize: 12 } },
        h('thead', null, h('tr', null, ['File', 'Size', 'Mode', 'Taken at', 'SHA-256', ''].map((t, i) => h('th', { key: i }, t)))),
        h('tbody', null, history.map((r) => h('tr', { key: r.backupId },
          h('td', null, h('code', null, r.fileName), !diskNames.has(r.fileName) && h('span', { className: 'badge badge-yellow', style: { marginLeft: 6 } }, 'missing')),
          h('td', null, fmtBytes(r.sizeBytes)),
          h('td', null, r.mode),
          h('td', null, new Date(r.takenAt).toLocaleString()),
          h('td', null, h('code', null, (r.sha256 || '').slice(0, 12) + '…')),
          h('td', null, h('button', { className: 'btn btn-sm btn-outline', disabled: busy, onClick: () => onDelete(r) }, 'Remove')))))));
  }

  function MigrationTable({ rows, planFor, onPlan, onApply, onVerify }) {
    const head = ['ID', 'Story', 'Status', 'Applied', 'Engines', 'Risk', 'Actions'];
    return h('div', { className: 'card' },
      h('table', null,
        h('thead', null, h('tr', null, head.map((t) => h('th', { key: t }, t)))),
        h('tbody', null, rows.map((m) => h('tr', { key: m.id },
          h('td', null, h('strong', null, m.id), h('div', { style: { fontSize: 11, color: '#64748b' } }, m.description)),
          h('td', null, m.story),
          h('td', null, h(D.StatusBadge, { status: m.status })),
          h('td', { style: { fontSize: 12 } }, m.appliedAt ? new Date(m.appliedAt).toLocaleString() : '—'),
          h('td', { style: { fontSize: 12 } }, m.engines.join(', ')),
          h('td', { style: { fontSize: 11, color: '#92400e' } }, m.risk),
          h('td', null, m.actions.length === 0
            ? h('span', { style: { fontSize: 11 } }, 'PostgreSQL only')
            : h('div', { style: { display: 'flex', gap: 4 } },
              h('button', { className: 'btn btn-sm btn-outline', onClick: () => onPlan(m, 'apply') }, 'Plan'),
              h('button', { className: 'btn btn-sm btn-outline', onClick: () => onPlan(m, 'rollback'), disabled: !m.rollback, title: m.rollback ? '' : 'no tested rollback' }, 'Rollback'),
              h('button', { className: 'btn btn-sm btn-primary', disabled: planFor !== m.id, title: planFor !== m.id ? 'Plan this migration first' : '', onClick: () => onApply(m) }, 'Apply'),
              h('button', { className: 'btn btn-sm btn-outline', onClick: () => onVerify(m) }, 'Verify'))))))));
  }

  function VerifyBox({ result, onClose }) {
    return h('div', { className: 'card' },
      h('h3', null, (result.ok ? '✔ ' : '✖ ') + 'Verify ' + result.migration.id + ' — ' + (result.ok ? 'passed' : 'failed') + ' (' + result.status + ')'),
      h('pre', { style: { background: '#0f172a', color: '#e2e8f0', padding: 8, borderRadius: 4, fontSize: 11, whiteSpace: 'pre-wrap' } }, (result.checks || []).join('\n')),
      h('button', { className: 'btn btn-sm btn-outline', onClick: onClose }, 'Close'));
  }

  function MigrationsPage() {
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);
    const [plan, setPlan] = useState(null);
    const [planFor, setPlanFor] = useState(null);
    const [confirming, setConfirming] = useState(null);
    const [job, setJob] = useState(null);
    const [verifyResult, setVerifyResult] = useState(null);
    const [recording, setRecording] = useState(false);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
      const res = await api('/migrations');
      if (!res) return;
      if (res.__error) { setError(res); return; }
      setData(res);
      setError(null);
      if (res.activeJob && !TERMINAL.includes(res.activeJob.state)) setJob(res.activeJob);
    }, []);

    useEffect(() => { load(); }, [load]);

    useEffect(() => {
      if (!job || TERMINAL.includes(job.state)) return undefined;
      const t = setInterval(async () => {
        const j = await api('/migrations/jobs/' + job.id);
        if (j && !j.__error) {
          setJob(j);
          if (TERMINAL.includes(j.state)) load();
        }
      }, 1500);
      return () => clearInterval(t);
    }, [job, load]);

    const run = async (fn) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
    const onPlan = (m, kind) => run(async () => {
      const res = await api('/migrations/' + m.id + (kind === 'rollback' ? '/rollback' : '') + '/plan', POST({}));
      if (res && !res.__error) { setPlan(res); setPlanFor({ id: m.id, kind }); setError(null); } else setError(res);
    });
    const onVerify = (m) => run(async () => {
      const res = await api('/migrations/' + m.id + '/verify', POST({}));
      if (res && !res.__error) { setVerifyResult({ migration: m, ok: res.ok, status: res.status, checks: res.checks }); load(); } else setError(res);
    });
    const onConfirmApply = (typed) => run(async () => {
      if (!plan || !planFor) {
        setError({ error: 'PLAN_MISSING', message: 'No active plan found. Click Plan first, then Apply.' });
        setConfirming(null);
        return;
      }
      const base = '/migrations/' + planFor.id + (planFor.kind === 'rollback' ? '/rollback' : '');
      const latest = data && data.backup ? data.backup.latest : null;
      const res = await api(base + '/apply', POST({ planId: plan.planId, planHash: plan.planHash, confirmDatabase: typed, ...(latest ? { backupId: latest.backupId } : {}) }));
      if (res && !res.__error) {
        setConfirming(null);
        if (res.jobId) setJob({ id: res.jobId, migrationId: planFor.id, kind: planFor.kind, state: 'queued', progress: null, logTail: ['Job queued…'] });
        setError(null);
        await load();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setError(res || { error: 'REQUEST_FAILED', message: 'Server did not respond to apply request.' });
      }
    });
    const onTriggerBackup = () => run(async () => {
      const res = await api('/migrations/backup/trigger', POST({}));
      if (res && !res.__error) {
        if (res.jobId) setJob({ id: res.jobId, migrationId: 'backup', kind: 'backup', state: 'queued', progress: null, logTail: ['Backup job queued…'] });
        setError(null);
        await load();
      } else setError(res);
    });
    const onComputeHash = (fileName) => api('/migrations/backup/hash', POST({ fileName }));
    const onRecordBackup = (form) => run(async () => {
      const res = await api('/migrations/backup/record', POST(form));
      setRecording(false);
      if (res && !res.__error) { setError(null); await load(); } else setError(res);
    });
    const onDeleteBackup = (r) => {
      if (!window.confirm('Remove backup record "' + r.fileName + '" from history?')) return;
      run(async () => {
        const res = await api('/migrations/backup/' + encodeURIComponent(r.backupId), { method: 'DELETE', headers: { 'X-SA4E-Admin-Action': 'migrations' } });
        if (res && !res.__error) { setError(null); await load(); } else setError(res || { error: 'DELETE_FAILED', message: 'Failed to remove backup record.' });
      });
    };
    const onCancelJob = () => run(async () => {
      const res = await api('/migrations/jobs/' + job.id + '/cancel', POST({}));
      if (res && res.__error) setError(res);
    });

    const rows = data ? data.migrations : [];
    const planRow = planFor ? rows.find((r) => r.id === planFor.id) : null;
    return h('div', null,
      h('div', { className: 'header' }, h('h2', null, 'Migrations'), busy && h('span', { style: MUTED }, 'Working…')),
      h(D.ErrorBox, { error }),
      data && h(TargetBanner, { target: data.target, setting: data.setting }),
      data && h(BackupPanel, { backup: data.backup, busy, onTrigger: onTriggerBackup, onRecord: () => setRecording(true), onDelete: onDeleteBackup }),
      job && h(D.JobPanel, { job, onCancel: onCancelJob, onClose: () => setJob(null) }),
      h(MigrationTable, { rows, planFor: planFor && planFor.id, onPlan, onApply: (m) => setConfirming(m), onVerify }),
      plan && planRow && h(D.PlanPanel, { plan, migration: planRow, onApply: () => setConfirming(planRow), onClose: () => { setPlan(null); setPlanFor(null); } }),
      verifyResult && h(VerifyBox, { result: verifyResult, onClose: () => setVerifyResult(null) }),
      confirming && data && plan && h(D.ConfirmDialog, { migration: confirming, target: data.target, plan, backup: data.backup, busy, error, onConfirm: onConfirmApply, onCancel: () => setConfirming(null) }),
      recording && h(D.BackupDialog, { backup: data && data.backup, busy, onSubmit: onRecordBackup, onComputeHash, onClose: () => setRecording(false) }));
  }

  window.MigrationsPage = MigrationsPage;
})();