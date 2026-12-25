/**
 * SA4E-459 FEAT-002 — the recorded CLI golden cases (refusal paths + read-only success on UAT).
 * The script paths/arguments are the exact npm aliases of backend/package.json.
 */
import type { GoldenCase } from './golden-harness.js';

const CHUNK = 'scripts/kb-chunk-store/chunk-migrate.mjs';
const MIGRATE = 'scripts/kb-vector-store/migrate-vectors.mjs';
const DRAIN = 'scripts/kb-vector-store/drain-vectors.mjs';
const ROLLBACK = 'scripts/kb-vector-store/rollback-vectors.mjs';
const BACKLOG = 'scripts/kb-backlog/drain-backlog.mjs';
const DOCGRAPH = 'scripts/kb-doc-graph/backfill.mjs';

/** Gate refusals: no write gate in the env, so every `--apply` is refused (exit 2). */
export const REFUSAL_CASES: readonly GoldenCase[] = [
  { name: 'chunk no-mode', script: CHUNK, args: [], needsDb: false },
  { name: 'chunk apply refused', script: CHUNK, args: ['--apply'], needsDb: false },
  { name: 'chunk apply prod target refused', script: CHUNK, args: ['--apply'], env: { KB_CHUNK_TARGET_DB: 'sa4e_db', KB_CHUNK_ALLOW_WRITE: '1' }, needsDb: false },
  { name: 'migrate-vectors mode conflict', script: MIGRATE, args: ['--dry-run', '--apply'], needsDb: false },
  { name: 'migrate-vectors apply refused', script: MIGRATE, args: ['--apply'], needsDb: true },
  { name: 'drain-vectors apply refused', script: DRAIN, args: ['--apply'], needsDb: true },
  { name: 'drain-vectors bad scope', script: DRAIN, args: ['--dry-run'], env: { KB_VECTOR_DRAIN_SCOPE: 'bogus' }, needsDb: false },
  { name: 'rollback-vectors apply refused', script: ROLLBACK, args: ['--apply'], needsDb: true },
  { name: 'drain-backlog apply refused', script: BACKLOG, args: ['--apply'], needsDb: true },
  { name: 'drain-backlog mode conflict', script: BACKLOG, args: ['--dry-run', '--apply'], needsDb: false },
  { name: 'backfill no-mode', script: DOCGRAPH, args: [], needsDb: false },
  { name: 'backfill apply refused', script: DOCGRAPH, args: ['--apply'], needsDb: false },
];

/** Read-only success paths on the UAT database (skipped when PostgreSQL is unreachable). */
export const SUCCESS_CASES: readonly GoldenCase[] = [
  { name: 'chunk --plan', script: CHUNK, args: ['--plan'], needsDb: true, stableKeys: ['mode', 'target', 'version', 'name', 'statement_count', 'checksum', 'rollback_supported'] },
  { name: 'chunk --verify', script: CHUNK, args: ['--verify'], needsDb: true, stableKeys: ['mode', 'target', 'version', 'checksum'] },
  { name: 'migrate-vectors --dry-run', script: MIGRATE, args: ['--dry-run'], needsDb: true, stableKeys: ['mode'] },
  { name: 'drain-vectors --dry-run', script: DRAIN, args: ['--dry-run'], needsDb: true, stableKeys: ['mode', 'scope'] },
  { name: 'drain-backlog --dry-run', script: BACKLOG, args: ['--dry-run'], needsDb: true, stableKeys: ['mode', 'taskTypes'] },
  { name: 'rollback-vectors --dry-run', script: ROLLBACK, args: ['--dry-run'], needsDb: true, stableKeys: ['mode', 'statements', 'ticketProvenanceSources'] },
];
// The doc-graph `--plan` scans the whole corpus (minutes) and is covered by the refusal cases only.
