/**
 * SA4E-479 — startup hook: opt-in DDL-only auto-migrate (`AUTO_MIGRATE_DDL`, default OFF).
 * Runs after the admin DB init and job recovery. A failure is logged LOUDLY and does not
 * stop the server: the console still refuses work through its own guards (fail-closed),
 * so a partial schema can never silently allow an apply. No backfill / re-embed ever runs here.
 */
import type pino from 'pino';
import { getDbAdapter } from '../admin/db/core.js';
import { runAutoMigrateDdl } from '../modules/memory/migrations/console/boot/AutoMigrateDdl.js';

/** Apply the missing idempotent DDL when the opt-in flag is on; logs the outcome. */
export async function autoMigrateDdlAtBoot(logger: pino.Logger): Promise<void> {
  try {
    const result = await runAutoMigrateDdl(getDbAdapter(), logger);
    if (result.enabled && result.failed.length > 0) {
      logger.error({ failed: result.failed },
        'SA4E-479: boot auto-migrate left statements unapplied — verify the schema in the Migrations console');
    }
  } catch (err) {
    logger.error({ err },
      'SA4E-479: boot auto-migrate aborted; the console stays fail-closed until the schema is verified');
  }
}
