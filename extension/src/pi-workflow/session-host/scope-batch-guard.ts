/**
 * SA4E-454 dot 8.6 Muc 4 — the BATCH-SCOPE LOCK (`<dir>#files=a.ts,b.ts`).
 *
 * THE MEASURED DEFECT (worker `15eb370a` Round 1, batch `#files=5 files` over
 * `backend/src` + `extension/src`): the OOS guard only knows the base DIR
 * (`stripBatchSuffix`), so the worker read 17–20 files outside its explicit
 * batch — 14.1 + 10.4 minutes burned, the 30-minute delegation budget burst,
 * and the Round-2 verifier never spawned (the false positive `F-03` was never
 * refuted).
 *
 * THE RULE: inside the base dir the worker may read ONLY its batch files (+ a
 * same-stem `*.test.ts` sibling) plus at most TWO distinct dependency files
 * (the callee-lookup pattern `MemoryModule.ts → MemoryModuleBuilder.ts`). The
 * 3rd distinct outside-batch read is blocked. A non-batch scope is a no-op.
 */
import * as path from 'node:path';
import { parseBatchScope, type BatchScope } from '../peer/delegation-scope-batch.js';
import { formatDenial } from './denial-message.js';
import { toolsWithCategory } from './tool-capability-registry.js';

/** How many DISTINCT files outside the batch the worker may still read. */
export const MAX_BATCH_EXTERNAL_DEPS = 2;

/** The read tools the lock applies to (grep/find/ls keep the scope-dir rule). */
const LOCKED_READ_TOOLS = toolsWithCategory('pathArgReader');

/** The workspace-relative POSIX key of a target path (case-insensitive). */
function relKeyOf(workspaceRoot: string, raw: string): string {
  const rel = path.relative(workspaceRoot, path.resolve(workspaceRoot, raw)).replace(/\\/g, '/');
  return rel.toLowerCase();
}

/** The lower-cased workspace-relative batch files (one canonical shape). */
function batchKeysOf(batch: BatchScope): Set<string> {
  return new Set(batch.files.map((f) => f.replace(/\\/g, '/').toLowerCase()));
}

/** True when `key` is the same-stem test file of a batch member. */
function isTestSibling(key: string, batchFiles: Iterable<string>): boolean {
  const m = /^(.*)\.test\.tsx?$/i.exec(key);
  if (!m) return false;
  const stem = m[1];
  for (const f of batchFiles) {
    const fStem = /^(.*)\.tsx?$/i.exec(f)?.[1] ?? f;
    if (stem === fStem) return true;
  }
  return false;
}

/** The lock of ONE worker session (constructed per tool-feedback extension). */
export class BatchScopeGuard {
  private readonly batch: BatchScope | null;
  private readonly workspaceRoot: string;
  private readonly batchFiles: Set<string>;
  private readonly externalReads = new Set<string>();

  constructor(workspaceRoot: string, rawScope: string | undefined) {
    this.workspaceRoot = workspaceRoot;
    this.batch = rawScope ? parseBatchScope(rawScope) : null;
    this.batchFiles = this.batch ? batchKeysOf(this.batch) : new Set();
  }

  /** True when the worker carries an explicit `#files=` batch. */
  get active(): boolean {
    return this.batch !== null;
  }

  /**
   * The `tool_call` verdict for a read (undefined = allow). A non-batch
   * scope, another tool, or a batch/dependency file passes; the 3rd distinct
   * outside-batch file is blocked with `BATCH_SCOPE_LIMIT`.
   */
  onToolCall(toolName: string, input: unknown): { block: true; reason: string } | undefined {
    if (!this.batch || !LOCKED_READ_TOOLS.has(toolName)) return undefined;
    const raw = String((input as { path?: unknown; file_path?: unknown })?.path
      ?? (input as { file_path?: unknown })?.file_path ?? '').trim();
    if (!raw) return undefined;
    const key = relKeyOf(this.workspaceRoot, raw);
    if (this.batchFiles.has(key) || isTestSibling(key, this.batchFiles)) return undefined;
    if (this.externalReads.has(key)) return undefined; // already one of the 2 deps
    if (this.externalReads.size < MAX_BATCH_EXTERNAL_DEPS) {
      this.externalReads.add(key);
      return undefined;
    }
    // SA4E-445 Contract B: 3-part denial (what / why / next). The
    // `BATCH_SCOPE_LIMIT` rule id is load-bearing (tests + the model's
    // learned correction scan for it).
    return {
      block: true,
      reason: formatDenial({
        what: `BATCH_SCOPE_LIMIT: '${toolName}' target is outside your assigned batch`,
        why: `the batch lock allows ONLY [${[...this.batchFiles].join(', ')}] (+ at most ${MAX_BATCH_EXTERNAL_DEPS} imported dependency files)`,
        nextStep: 'stop exploring other files — submit_finding any verified defects in your assigned files and write your final report.',
      }),
    };
  }
}
