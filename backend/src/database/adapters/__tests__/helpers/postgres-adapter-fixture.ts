/**
 * SA4E-445 — the shared fixture of the PostgresAdapter suites.
 *
 * BR-18 split: the adapter suite was over the 200-line budget — it is now
 * two files (lifecycle/queries + transactions/metadata) sharing this fixture.
 * The `vi.mock('pg')` bootstrap stays in EACH test file (vi.mock is file
 * scoped and hoisted), the adapter factory lives here.
 */
import { PostgresAdapter } from '../../PostgresAdapter.js';

/** A PostgresAdapter pointed at a local (mocked) server. */
export function makePostgresAdapter(): PostgresAdapter {
  return new PostgresAdapter({
    host: 'localhost', port: 5432, username: 'u', password: 'p',
    database: 'sa4e', ssl: false, pool: { min: 1, max: 3 },
  });
}
