/**
 * Controlled chunk-schema migration entry point — SA4E-460 / C2.
 *
 * The three npm aliases use the same script and select a fixed mode:
 *   kb:chunk:migrate:plan   -> --plan
 *   kb:chunk:migrate:apply  -> --apply
 *   kb:chunk:migrate:verify -> --verify
 */
import { refuse } from './lib/kb-chunk-errors.mjs';
import { resolveChunkMode } from './lib/kb-chunk-mode.mjs';
import { runChunkMigration } from './lib/kb-chunk-runner.mjs';

try {
  const argv = process.argv.slice(2);
  const mode = resolveChunkMode(argv);
  await runChunkMigration({ argv, env: process.env, mode });
} catch (error) {
  refuse(error);
}
