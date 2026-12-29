/**
 * SA4E-445 PHẦN 17 — the LOCAL COPY of a worker report (on disk).
 *
 * Split out of worker-findings-kb-ingest.ts: that file was at the 200-line
 * budget and PHẦN 17 had to add the capping logic (P0-1).
 *
 * WHY the local copy exists: a KB outage must never lose a report — the
 * report is ALSO written under the session's evidence directory
 * (`.pi/sessions/<sessionId>/findings/`).
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { WorkerFindingMeta } from '../session-host/worker-findings-types.js';

/** Path-safe slug of a worker scope ("dev-agent → backend/src" → "dev-agent-backend-src"). */
export function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'scope';
}

/**
 * SA4E-445 live `9b9af7b5` — a SHORT, STABLE hash of the FULL raw scope.
 *
 * WHY: `slug()` truncates at 60 chars, so two batch scopes of the same module
 * (`…/expression#files=…/ExprOperators.ts` and `…/expression#files=…/PegaExpressionAst.ts`)
 * collapsed onto ONE slug ⇒ ONE KB `source` ⇒ `mem_ingest` overwrote them
 * (both landed in `#653498`) ⇒ a lost report + a false `ROUND CONFLICT`.
 *
 * The hash is computed from the FULL raw scope (never from the truncated
 * slug) ⇒ two different scopes can never share it.
 */
export function scopeHash(rawScope: string): string {
  return crypto.createHash('sha1').update(rawScope, 'utf8').digest('hex').slice(0, 8);
}

/** The marker of a COVERAGE BATCH scope (the scope carries the file list). */
export const BATCH_SCOPE_MARKER = '#files=';

/**
 * True when the slug of the scope cannot identify it (truncated / a batch).
 *
 * `slug()` keeps 60 chars ⇒ a longer scope is cut; a batch scope always
 * carries the `#files=` list ⇒ it is cut too. Both cases need the hash.
 */
export function scopeNeedsHash(rawScope: string): boolean {
  return rawScope.includes(BATCH_SCOPE_MARKER) || rawScope.length > 60;
}

/**
 * SA4E-445 A4 — the discriminator of one worker inside a round.
 *
 * The scope is often EMPTY (the coordinator spawned five `qa-agent` workers
 * without a scope). Every one of them then produced the SAME KB source
 * (`…/r1/qa-agent/qa-agent`) and the second worker OVERWROTE the report of
 * the first one (KB #642058). The worker tab id is the stable, unique id of
 * the producer; when it is missing the report text is hashed instead.
 */
export function workerDiscriminator(meta: WorkerFindingMeta, text?: string): string {
  if (meta.workerTabId) return meta.workerTabId.slice(0, 8);
  if (!text) return '';
  return crypto.createHash('sha1').update(text, 'utf8').digest('hex').slice(0, 8);
}

/** SA4E-445 X3: always write a local copy so a KB outage never loses a report. */
export function writeLocalCopy(
  meta: WorkerFindingMeta,
  text: string,
  workspaceRoot: string,
): string | undefined {
  if (!meta.sessionId || !workspaceRoot) return undefined;
  try {
    const dir = path.join(workspaceRoot, '.code-intel', 'sessions', meta.sessionId, 'findings');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${slug(meta.scope)}-r${meta.round}-${workerDiscriminator(meta, text) || '0'}.md`);
    fs.writeFileSync(file, text, 'utf8');
    return file;
  } catch {
    return undefined;
  }
}
