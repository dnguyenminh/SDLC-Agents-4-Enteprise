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

  function ConfirmDialog({ migration, target, plan, backup, busy, onConfirm, onCancel }) {
    const [typed, setTyped] = useState('');
    const matched = typed === target.database;
    const latest = backup ? backup.latest : null;
    return h('div', { className: 'modal-overlay' },
      h('div', { className: 'modal-content' },
        h('div', { className: 'modal-header' },
          h('h3', null, 'Apply ' + migration.id),
          h('button', { className: 'modal-close', onClick: onCancel }, '✕')),
        h('div', { className: 'modal-body' },
          h('p', { style: { fontSize: 13 } }, 'Target: ', h('strong', null, target.database), ' (', target.engine, ')'),
          h('p', { style: { fontSize: 12, color: '#92400e' } }, migration.risk),
          h('p', { style: MUTED },
            latest ? 'Backup: ' + latest.fileName + ' (' + latest.mode + ', ' + new Date(latest.takenAt).toLocaleString() + ')'
              : 'Backup: none recorded — a production apply will be refused (412 BACKUP_REQUIRED)'),
          h('p', { style: MUTED }, plan.effects.length + ' change(s) planned · hash ' + plan.planHash.slice(0, 12) + '…'),
          h('label', { style: { fontSize: 12 } }, 'Type the database name to confirm:'),
          h('input', { className: 'input', value: typed, placeholder: target.database, onChange: (e) => setTyped(e.target.value) })),
        h('div', { className: 'modal-footer' },
          h('button', { className: 'btn btn-outline', onClick: onCancel }, 'Cancel'),
          h('button', { className: 'btn btn-danger', disabled: !matched || busy, title: matched ? '' : 'Type the database name to enable', onClick: () => onConfirm(typed) },
            busy ? 'Applying…' : 'Confirm apply'))));
  }

  function JobPanel({ job, onCancel }) {
    const meta = JOB_META[job.state] || { cls: 'badge-blue', label: job.state };
    const total = job.progress && job.progress.total;
    const pct = total ? Math.round(100 * (job.progress.done || 0) / total) : null;
    return h('div', { className: 'card' },
      h('h3', null, 'Job ' + job.id.slice(0, 8) + ' — ' + job.migrationId, ' ', h('span', { className: 'badge ' + meta.cls }, meta.label)),
      pct !== null && h('div', { className: 'score-bar', style: { margin: '8px 0' } }, h('div', { className: 'score-fill', style: { width: pct + '%' } })),
      h('pre', { style: PRE }, (job.logTail || []).join('\n') || '(no log yet)'),
      ['queued', 'running'].includes(job.state) && h('button', { className: 'btn btn-outline btn-sm', onClick: onCancel }, 'Request cancel'));
  }

  function BackupDialog({ busy, onSubmit, onClose }) {
    const [form, setForm] = useState({ fileName: '', sha256: '', sizeBytes: '', takenAt: '', note: '' });
    const set = (k) => (e) => setForm(Object.assign({}, form, { [k]: e.target.value }));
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
          field('fileName', 'File name (inside the backup directory)'),
          field('sha256', 'SHA-256 (hex)'), field('sizeBytes', 'Size (bytes)', 'number'), field('takenAt', 'Taken at', 'datetime-local'),
          field('note', 'Note (optional)')),
        h('div', { className: 'modal-footer' },
          h('button', { className: 'btn btn-outline', onClick: onClose }, 'Cancel'),
          h('button', { className: 'btn btn-primary', disabled: busy, onClick: submit }, busy ? 'Recording…' : 'Record backup'))));
  }

  window.MigrationsDialogs = { StatusBadge, ErrorBox, PlanPanel, ConfirmDialog, JobPanel, BackupDialog };
})();