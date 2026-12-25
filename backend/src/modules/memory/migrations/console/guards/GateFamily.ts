/**
 * SA4E-479 — GateFamily: adapters over the three UNCHANGED CLI guard contracts (TDD D1).
 * The console never re-implements a CLI rule; it calls the same pure functions on a synthetic env.
 */
import * as chunk from '../../chunk/cli-contract.js';
import * as vector from '../../../vector/cli-contract.js';
import * as backlog from '../../../task-queue/backlog-cli-contract.js';
import type { GateFamilyId } from '../models/MigrationDescriptor.js';

/** Common shape of the three CLI guard results. */
export interface GateResult { readonly ok: boolean; readonly code: string | null; readonly reason: string | null }

/** Env record the CLI guards read. */
export type GateEnv = Record<string, string | undefined>;

/** One CLI guard family. */
export interface GateFamily {
  readonly id: GateFamilyId;
  /** Env var prefix, for example `KB_CHUNK_`. */
  readonly prefix: string;
  checkTarget(env: GateEnv, measuredDb: string): GateResult;
  checkWrite(env: GateEnv): GateResult;
}

const FAMILIES: Readonly<Record<GateFamilyId, GateFamily>> = {
  chunk: {
    id: 'chunk', prefix: 'KB_CHUNK_',
    checkTarget: chunk.checkTargetDatabase, checkWrite: chunk.checkWriteGuards,
  },
  vector: {
    id: 'vector', prefix: 'KB_VECTOR_',
    checkTarget: vector.checkTargetDatabase, checkWrite: vector.checkWriteGuards,
  },
  backlog: {
    id: 'backlog', prefix: 'KB_BACKLOG_',
    checkTarget: backlog.checkBacklogTargetDatabase, checkWrite: backlog.checkBacklogWriteGuards,
  },
};

/** The guard family of an id. */
export function getGateFamily(id: GateFamilyId): GateFamily {
  return FAMILIES[id];
}
