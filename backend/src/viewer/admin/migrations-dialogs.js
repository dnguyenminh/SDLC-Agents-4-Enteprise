/**
 * SA4E-479 — Migrations console dialogs: status badge, inline error, plan panel, apply
 * confirmation, running job and backup record dialog. Plain JS (React.createElement), loaded
 * before migrations-page.js. Text goes through React text nodes only — NO
 * dangerouslySetInnerHTML; SQL and logs render inside <pre> as text (TDD 10). The Confirm
 * button stays disabled until the typed database name equals the target; the server re-checks
 * independently.
 */
(function () {
  const h = React.createElement;
  const { useState, useEffect } = React;

  const PRE = { background: '#0f172a', color: '#e2e8f0', padding: 8, borderRadius: 4, fontSize: 11, maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-all' };
  const MUTED = { fontSize: 12, color: '#64748b' };
  const STATUS_META = {
    'applied': { cls: 'badge-green', icon: '✔', label: 'Applied' },
    'not-applied': { cls: 'badge-blue', icon: '○', label: 'Not applied' },
    'partially-applied': { cls: 'badge-yellow', icon: '◐', label: 'Partially applied' },
    'drift': { cls: 'badge-red', icon: '⚠', label: 'Drift' },
    'failed': { cls: 'badge-red', icon: '✖', label: 'Failed' },
  };
  const JOB_META = {
    queued: { cls: 'badge-blue', label: 'Queued' }, running: { cls: 'badge-yellow', label: 'Running' },
    succeeded: { cls: 'badge-green', label: 'Succeeded' }, failed: { cls: 'badge-red', label: 'Failed' },
    cancelled: { cls: 'badge-red', label: 'Cancelled' }, interrupted: { cls: 'badge-red', label: 'Interrupted' },
  };

  function StatusBadge({ status }) {
    const meta = STATUS_META[status] || { cls: 'badge-blue', icon: '?', label: String(status) };
    return h('span', { className: 'badge ' + meta.cls, title: status }, (meta.icon ? meta.icon + ' ' : '') + meta.label);
  }

  function ErrorBox({ error }) {
    if (!error) return null;
    return h('div', { className: 'modal-error', role: 'alert' },
      h('strong', null, error.error || 'ERROR'), ' — ', error.message || 'the request failed');
  }

  /** Re-render every `ms` so countdowns stay live. */
  function useNowTick(ms) {
    const [, setTick] = useState(0);
    useEffect(() => {
      const t = setInterval(() => setTick((n) => n + 1), ms);
      return () => clearInterval(t);
    }, [ms]);
  }

  function PlanPanel({ plan, migration, onApply, onClose }) {
    useNowTick(1000);
    const remain = Math.max(0, new Date(plan.expiresAt).getTime() - Date.now());
    const clock = String(Math.floor(remain / 60000)).padStart(2, '0') + ':' + String(Math.floor(remain / 1000) % 60).padStart(2, '0');
    return h('div', { className: 'card' },
      h('h3', null, 'Plan — ' + migration.id),
      h('div', { style: MUTED }, 'Hash ', h('code', null, plan.planHash), ' · expires in ', clock),
      h('ul', { style: { margin: '8px 0 8px 18px', fontSize: 12 } }, plan.effects.map((e, i) => h('li', { key: i }, e))),
      plan.warnings.length > 0 && h('div', { className: 'badge badge-yellow', style: { margin: '0 0 8px' } }, plan.warnings.join(' · ')),
      h('pre', { style: PRE }, plan.sql.join('\n') || '(no statements)'),
      h('div', { style: Object.assign({}, MUTED, { margin: '8px 0' }) },
        Object.entries(plan.rowCounts).map(([k, v]) => k + ': ' + v).join(' · ') || 'no row counts'),
      h('div', { style: { display: 'flex', gap: 8 } },
        h('button', { className: 'btn btn-primary btn-sm', onClick: onApply }, 'Apply…'),
        h('button', { className: 'btn btn-outline btn-sm', onClick: onClose }, 'Close')));
  }

  function ConfirmDialog({ migration, target, plan, backup, busy, error, onConfirm, onCancel }) {
    const [selected, setSelected] = useState('');
    const matched = selected === target.database;
    const latest = backup ? backup.latest : null;
    return h('div', { className: 'modal-overlay' },
      h('div', { className: 'modal-content' },
        h('div', { className: 'modal-header' },
          h('h3', null, 'Apply ' + migration.id),
          h('button', { className: 'modal-close', onClick: onCancel }, '✕')),
        h('div', { className: 'modal-body' },
          error && h(ErrorBox, { error }),
          h('p', { style: { fontSize: 13 } }, 'Target: ', h('strong', null, target.database), ' (', target.engine, ')'),
          h('p', { style: { fontSize: 12, color: '#92400e' } }, migration.risk),
          h('p', { style: MUTED },
            latest ? 'Backup: ' + latest.fileName + ' (' + latest.mode + ', ' + new Date(latest.takenAt).toLocaleString() + ')'
              : 'Backup: none recorded — a production apply will be refused (412 BACKUP_REQUIRED)'),
          h('p', { style: MUTED }, plan.effects.length + ' change(s) planned · hash ' + plan.planHash.slice(0, 12) + '…'),
          h('label', { style: { fontSize: 12 } }, 'Select the database name to confirm:'),
          h('select', { className: 'input', value: selected, onChange: (e) => setSelected(e.target.value) },
            h('option', { value: '' }, '— Select database —'),
            h('option', { value: target.database }, target.database + ' (' + target.engine + ')'))),
        h('div', { className: 'modal-footer' },
          h('button', { className: 'btn btn-outline', onClick: onCancel }, 'Cancel'),
          h('button', { className: 'btn btn-danger', disabled: !matched || busy, title: matched ? '' : 'Select the database name to enable', onClick: () => onConfirm(selected) },
            busy ? 'Applying…' : 'Confirm apply'))));
  }

  function JobPanel({ job, onCancel, onClose }) {
    const meta = JOB_META[job.state] || { cls: 'badge-blue', label: job.state };
    const isActive = ['queued', 'running'].includes(job.state);
    const done = job.progress && typeof job.progress.done === 'number' ? job.progress.done : 0;
    const total = job.progress && typeof job.progress.total === 'number' && job.progress.total > 0 ? job.progress.total : null;
    const pct = total ? Math.min(100, Math.round(100 * done / total)) : (job.state === 'succeeded' ? 100 : (isActive ? 35 : 100));
    const barColor = job.state === 'failed' ? '#dc2626' : (job.state === 'succeeded' ? '#16a34a' : '#2563eb');
    const logs = Array.isArray(job.logTail) ? job.logTail : (job.logTail ? String(job.logTail).split('\n').filter(Boolean) : []);
    const lastStep = logs.length > 0 ? logs[logs.length - 1] : (isActive ? 'Waiting for first step…' : 'Finished');
    const progressText = total ? (total === 100 ? (pct + '%') : (done + ' / ' + total + ' (' + pct + '%)')) : (isActive ? (job.state === 'queued' ? 'Queued…' : 'Running…') : meta.label);
    return h('div', { className: 'card', style: { borderLeft: '4px solid ' + barColor } },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
        h('h3', { style: { margin: 0 } }, 'Job ' + String(job.id || '').slice(0, 8) + ' — ' + (job.migrationId || job.kind || 'job'), ' ',
          h('span', { className: 'badge ' + meta.cls }, meta.label)),
        h('span', { style: MUTED }, progressText)),
      h('div', { style: { height: 8, background: '#e2e8f0', borderRadius: 4, overflow: 'hidden', margin: '10px 0 6px' } },
        h('div', { style: { width: pct + '%', height: '100%', background: barColor, transition: 'width 0.3s ease', opacity: isActive && !total ? 0.75 : 1 } })),
      h('div', { style: { fontSize: 12, color: job.state === 'failed' ? '#b91c1c' : '#334155', marginBottom: 8 } },
        h('strong', null, 'Step: '), lastStep),
      job.errorCode && h('div', { className: 'modal-error', role: 'alert', style: { marginBottom: 8 } },
        h('strong', null, 'Error: '), job.errorCode),
      h('pre', { style: PRE }, logs.join('\n') || '(no log yet)'),
      h('div', { style: { display: 'flex', gap: 8, marginTop: 8 } },
        isActive && h('button', { className: 'btn btn-outline btn-sm', onClick: onCancel }, 'Request cancel'),
        !isActive && onClose && h('button', { className: 'btn btn-outline btn-sm', onClick: onClose }, 'Close')));
  }

  function BackupDialog({ backup, busy, onSubmit, onComputeHash, onClose }) {
    const files = (backup && Array.isArray(backup.availableFiles)) ? backup.availableFiles : [];
    const [form, setForm] = useState({ fileName: '', sha256: '', sizeBytes: '', takenAt: '', note: '' });
    const [hashing, setHashing] = useState(false);
    const [hashErr, setHashErr] = useState('');
    const set = (k) => (e) => setForm(Object.assign({}, form, { [k]: e.target.value }));
    const toLocalDt = (iso) => {
      const d = new Date(iso);
      const pad = (n) => String(n).padStart(2, '0');
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    };
    const pickFile = (e) => {
      const name = e.target.value;
      setHashErr('');
      const found = files.find((f) => f.fileName === name);
      if (!found) { setForm(Object.assign({}, form, { fileName: name })); return; }
      setForm(Object.assign({}, form, { fileName: found.fileName, sizeBytes: String(found.sizeBytes), takenAt: toLocalDt(found.modifiedAt), sha256: '' }));
    };
    const computeHash = async () => {
      if (!onComputeHash || !form.fileName) return;
      setHashing(true);
      setHashErr('');
      try {
        const res = await onComputeHash(form.fileName);
        if (res && !res.__error && res.sha256) {
          setForm(Object.assign({}, form, { sha256: res.sha256, sizeBytes: String(res.sizeBytes || form.sizeBytes), takenAt: res.takenAt ? toLocalDt(res.takenAt) : form.takenAt }));
        } else {
          setHashErr((res && res.message) || 'Could not compute SHA-256');
        }
      } finally {
        setHashing(false);
      }
    };
    const submit = () => onSubmit({
      fileName: form.fileName, sha256: form.sha256, sizeBytes: Number(form.sizeBytes),
      takenAt: form.takenAt ? new Date(form.takenAt).toISOString() : '', note: form.note || undefined,
    });
    const field = (k, label, type) => h('div', { className: 'form-field full' }, h('label', null, label),
      h('input', { className: 'input', type: type || 'text', value: form[k], onChange: set(k) }));
    return h('div', { className: 'modal-overlay' },
      h('div', { className: 'modal-content' },
        h('div', { className: 'modal-header' },
          h('h3', null, 'Record a verified backup'),
          h('button', { className: 'modal-close', onClick: onClose }, '✕')),
        h('div', { className: 'modal-body' },
          h('p', { style: MUTED }, 'The file must exist in the server backup directory; the server re-computes SHA-256 and refuses on any mismatch. A recorded backup is not a restore proof.'),
          backup && backup.backupDir && h('p', { style: MUTED }, 'Backup folder: ', h('code', null, backup.backupDir)),
          files.length > 0 && h('div', { className: 'form-field full' },
            h('label', null, 'Select existing file in backup folder'),
            h('select', { className: 'input', value: form.fileName, onChange: pickFile },
              h('option', { value: '' }, '— Choose a file —'),
              files.map((f) => h('option', { key: f.fileName, value: f.fileName }, f.fileName + ' (' + (f.sizeBytes / (1024 * 1024)).toFixed(1) + ' MB)')))),
          field('fileName', 'File name (inside the backup directory)'),
          h('div', { className: 'form-field full' },
            h('label', null, 'SHA-256 (hex)'),
            h('div', { style: { display: 'flex', gap: 8 } },
              h('input', { className: 'input', style: { flex: 1 }, type: 'text', value: form.sha256, onChange: set('sha256') }),
              h('button', { className: 'btn btn-outline btn-sm', type: 'button', disabled: !form.fileName || hashing || busy, onClick: computeHash }, hashing ? 'Computing…' : 'Compute SHA-256')),
            hashErr && h('div', { style: { fontSize: 11, color: '#dc2626', marginTop: 4 } }, hashErr)),
          field('sizeBytes', 'Size (bytes)', 'number'), field('takenAt', 'Taken at', 'datetime-local'),
          field('note', 'Note (optional)')),
        h('div', { className: 'modal-footer' },
          h('button', { className: 'btn btn-outline', onClick: onClose }, 'Cancel'),
          h('button', { className: 'btn btn-primary', disabled: busy || hashing, onClick: submit }, busy ? 'Recording…' : 'Record backup'))));
  }

  window.MigrationsDialogs = { StatusBadge, ErrorBox, PlanPanel, ConfirmDialog, JobPanel, BackupDialog };
})();