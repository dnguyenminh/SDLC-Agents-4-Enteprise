/**
 * SA4E-411 Wave 5 (Gap #5) — Sandbox validation/execution and error mapping helpers.
 */

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import type { Context } from 'hono';
import type { Logger } from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { AgentStateError } from '../../engine/agent/agent-state-guard.js';
import { PatchDiffError } from '../../engine/security/fs-patch-io.js';
import {
  buildArgVector, DEFAULT_CONTAINER_LIMITS, DEFAULT_NETWORK_POLICY, isRegistryAllowed,
  resolveWorkspacePath, SandboxViolationError, validateContainerLimits,
  type CommandVector, type ContainerLimits, type NetworkPolicy,
} from '../../engine/security/sandbox.js';
import type { ApplyRejection } from '../../engine/security/staged-patch.js';
import { mapAgentError, readOptionalString, readRequiredString } from './engine-agent-helpers.js';

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 30_000;
const MAX_BUFFER_BYTES = 1024 * 1024;

export interface ValidatedSandboxRequest { vec: CommandVector; cwd: string; timeoutMs: number; runId?: string; changeSetId?: string; }
export interface SandboxExecResult { exitCode: number; stdout: string; stderr: string; }

function parseStringArray(raw: unknown, field: string): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || !raw.every((x) => typeof x === 'string')) throw new AgentStateError('INVALID_ARGS', `${field} must be string[]`);
  return raw;
}

function parseContainerLimits(raw: unknown): ContainerLimits {
  if (raw === undefined || raw === null) return DEFAULT_CONTAINER_LIMITS;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new AgentStateError('INVALID_ARGS', 'container_limits must be an object');
  const obj = raw as Partial<ContainerLimits>;
  return {
    rootless: obj.rootless ?? DEFAULT_CONTAINER_LIMITS.rootless,
    memoryMB: obj.memoryMB ?? DEFAULT_CONTAINER_LIMITS.memoryMB,
    cpuPercent: obj.cpuPercent ?? DEFAULT_CONTAINER_LIMITS.cpuPercent,
    diskMB: obj.diskMB ?? DEFAULT_CONTAINER_LIMITS.diskMB,
    pids: obj.pids ?? DEFAULT_CONTAINER_LIMITS.pids,
  };
}

function resolveNetworkPolicy(raw: unknown): NetworkPolicy {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_NETWORK_POLICY;
  const obj = raw as Partial<NetworkPolicy>;
  const allowed = new Set(DEFAULT_NETWORK_POLICY.registryAllowlist);
  const requested = Array.isArray(obj.registryAllowlist)
    ? obj.registryAllowlist.filter((h): h is string => typeof h === 'string' && allowed.has(h))
    : DEFAULT_NETWORK_POLICY.registryAllowlist;
  return { allowNetwork: obj.allowNetwork === true, registryAllowlist: requested };
}

function validateNetworkHosts(body: Record<string, unknown>): void {
  const hosts = parseStringArray(body.network_hosts, 'network_hosts');
  const single = readOptionalString(body, 'registry_host');
  if (single) hosts.push(single);
  if (hosts.length === 0) return;
  const policy = resolveNetworkPolicy(body.network_policy);
  for (const host of hosts) {
    if (!isRegistryAllowed(policy, host)) throw new SandboxViolationError('NETWORK_HOST_FORBIDDEN', host);
  }
}

function parseTimeoutMs(raw: unknown): number {
  if (raw === undefined || raw === null) return DEFAULT_TIMEOUT_MS;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 100) throw new AgentStateError('INVALID_ARGS', 'timeout_ms must be >= 100');
  return Math.min(Math.floor(raw), MAX_TIMEOUT_MS);
}

/** Validate executable allowlist, shell metachars, container limits, network hosts, and cwd. */
export function validateSandboxInput(body: Record<string, unknown>, workspaceRoot: string): ValidatedSandboxRequest {
  const executable = readRequiredString(body, 'executable');
  const args = parseStringArray(body.args, 'args');
  const pathLikeFrom = body.path_like_from === undefined ? undefined : Number(body.path_like_from);
  if (pathLikeFrom !== undefined && (!Number.isInteger(pathLikeFrom) || pathLikeFrom < 0)) {
    throw new AgentStateError('INVALID_ARGS', 'path_like_from must be integer >= 0');
  }
  const vec = buildArgVector(executable, args, pathLikeFrom);
  const violations = validateContainerLimits(parseContainerLimits(body.container_limits ?? body.limits));
  if (violations.length > 0) throw new SandboxViolationError('CONTAINER_LIMITS_VIOLATION', violations.join('; '));
  validateNetworkHosts(body);
  const relCwd = readOptionalString(body, 'cwd');
  const cwd = relCwd ? resolveWorkspacePath(workspaceRoot, relCwd) : fs.realpathSync(workspaceRoot);
  return {
    vec, cwd, timeoutMs: parseTimeoutMs(body.timeout_ms),
    runId: readOptionalString(body, 'run_id'), changeSetId: readOptionalString(body, 'change_set_id'),
  };
}

/** Execute validated command vector with shell: false, timeout, and maxBuffer bounds. */
export function runSandboxCommand(vec: CommandVector, cwd: string, timeoutMs: number): Promise<SandboxExecResult> {
  return new Promise((resolve, reject) => {
    execFile(vec.executable, vec.args, { cwd, shell: false, timeout: timeoutMs, maxBuffer: MAX_BUFFER_BYTES, windowsHide: true },
      (err, stdout, stderr) => {
        if (!err) return resolve({ exitCode: 0, stdout: String(stdout), stderr: String(stderr) });
        const code = (err as NodeJS.ErrnoException & { code?: number | string }).code;
        if (typeof code === 'number') return resolve({ exitCode: code, stdout: String(stdout), stderr: String(stderr) });
        if (err.killed) return resolve({ exitCode: 124, stdout: String(stdout), stderr: String(stderr) || 'timeout' });
        reject(err);
      });
  });
}

/** Persist an audit row in execution_run when sandbox exec is linked to an agent_run. */
export async function recordSandboxExecution(
  db: QueryDatabaseAdapter, projectId: string, runId: string,
  changeSetId: string | undefined, vec: CommandVector, exitCode: number,
): Promise<string> {
  const id = randomUUID();
  const command = [vec.executable, ...vec.args].join(' ').slice(0, 512);
  await db.runAsync(
    `INSERT INTO execution_run (id, project_id, agent_run_id, change_set_id, command, exit_code, log_ref, started_at, finished_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [id, projectId, runId, changeSetId ?? null, command, exitCode, `sandbox:${exitCode === 0 ? 'OK' : 'FAIL'}`],
  );
  return id;
}

/** Resolve the session's pinned commit_id for an owned agent_run. */
export async function resolveRunCommitId(db: QueryDatabaseAdapter, runId: string, projectId: string): Promise<string> {
  const row = await db.getAsync<{ commit_id: string }>(
    `SELECT s.commit_id FROM agent_run r JOIN chat_session s ON s.id = r.chat_session_id WHERE r.id = ? AND r.project_id = ?`,
    [runId, projectId],
  );
  if (!row) throw new AgentStateError('RUN_NOT_FOUND', `agent_run ${runId}`);
  return row.commit_id;
}

/** Map ApplyRejection codes to REST HTTP status codes. */
export function mapApplyRejectionStatus(rejected?: ApplyRejection): 400 | 403 | 404 | 409 {
  if (rejected === 'NOT_APPROVED' || rejected === 'APPROVAL_MISMATCH') return 403;
  if (rejected === 'STALE_BASE' || rejected === 'ALREADY_APPLIED' || rejected === 'DISCARDED') return 409;
  if (rejected === 'CHANGE_SET_NOT_FOUND' || rejected === 'PATCH_NOT_STAGED') return 404;
  return 400;
}

/** Map sandbox, diff, and agent errors to structured JSON HTTP responses. */
export function mapPatchRouteError(c: Context, err: unknown, logger: Logger): Response {
  if (err instanceof SandboxViolationError) return c.json({ data: null, error: { code: err.rule, message: err.message } }, 403);
  if (err instanceof PatchDiffError) return c.json({ data: null, error: { code: err.code, message: err.message } }, 422);
  return mapAgentError(c, err, logger);
}
