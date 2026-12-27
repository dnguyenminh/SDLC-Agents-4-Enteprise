/**
 * SA4E-479 — GateEnvBuilder: builds the synthetic env a family's CLI guards read (TDD D2).
 * `process.env` is never touched; the record is passed to the executor and to guard check 13.
 */
import type { GateEnv, GateFamily } from './GateFamily.js';

/** Inputs of one build. */
export interface GateEnvParams {
  /** The measured database name. */
  readonly database: string;
  readonly isProduction: boolean;
  /** True once the backup is verified (prod) or advisory (non-prod). */
  readonly backupVerified: boolean;
  readonly appliedBy: string;
  readonly backupRef?: string;
}

/**
 * Build the env for one apply. Only the UI-level guards (1 to 12) may call this.
 * @returns a fresh record owned by the caller
 */
export function buildGateEnv(family: GateFamily, p: GateEnvParams): Record<string, string> {
  const px = family.prefix;
  const env: Record<string, string> = {
    [`${px}MODE`]: 'APPLY',
    [`${px}TARGET_DB`]: p.database,
    [`${px}ALLOW_WRITE`]: '1',
    [`${px}BACKUP_VERIFIED`]: p.backupVerified ? '1' : '0',
  };
  if (p.isProduction) env[`${px}ALLOW_PROD`] = '1';
  if (family.id === 'chunk') {
    env.KB_CHUNK_APPLIED_BY = p.appliedBy;
    env.KB_CHUNK_BACKUP_REF = p.backupRef ?? 'console-backup';
  }
  return env;
}
