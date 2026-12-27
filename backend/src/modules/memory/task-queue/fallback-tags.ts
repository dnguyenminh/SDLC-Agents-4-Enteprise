/**
 * Fallback tag derivation + persistence — extracted from TaskWorker (SA4E-337 Fix #5).
 */
import type { PendingTask } from './models.js';
import type { TagEnrichmentDeps } from './worker-context.js';
import { isMissingColumnError } from './missing-column.js';

/**
 * SA4E-337 FSD §6: folders that must never be used as a fallback tag
 * (BR-10 / BR-23 — denylisted folders fall through to the nearest ancestor).
 */
const FALLBACK_TAG_DENYLIST = new Set([
  'diagrams', 'testdata', 'templates', 'node_modules', '.git',
  'dist', 'build', 'out', '.opencode', '.code-intel', '.analysis',
]);

/** Windows drive segment (e.g. "C:") — never a meaningful tag. */
const DRIVE_SEGMENT = /^[A-Za-z]:$/;

/**
 * SA4E-337: pure fallback tag derivation used when the LLM is unavailable (Fix #5).
 *
 * Rules (FSD §5 / STC UT-79..82):
 * - ticket folder (`SA4E-337`) → `sa4e` + `sa4e-337`; feature folder (`F3`) → `feature` + `f3`
 * - doc-type file/folder (`BRD.md`) → `brd` (any level)
 * - parent-folder fallback (BR-20): nearest NON-denylisted folder; denylisted folder
 *   falls through to its grandparent (FSD EF-2 / TC-16)
 * - root-level file with no folder (FSD TC-11, STC UT-82) → `documents`
 * - content heuristics (`#### STORY` → `user-story`, …)
 * - merged with `existing_tags` dedup (BR-22), never empty (BR-08/BR-11);
 *   nothing derivable at all → `unknown` (BR-24)
 */
export function extractFallbackTags(payload: { source?: string; content?: string; existing_tags?: string }): string[] {
  const segments = (payload.source || '').replace(/\\/g, '/').split('/').filter(Boolean);
  const tags = [...pathTags(segments), ...parentFolderTags(segments), ...contentTags(payload.content || '')];
  const existing = payload.existing_tags
    ? payload.existing_tags.split(',').map((t: string) => t.trim()).filter(Boolean)
    : [];
  const merged = mergeTagsCaseInsensitive([...existing, ...tags]);
  // BR-24: nothing derivable at all → `unknown` (never empty, BR-08/BR-11).
  return merged.length === 0 ? ['unknown'] : merged;
}
/** 1) ticket / feature / doc-type segments — matched at any depth. */
function pathTags(segments: string[]): string[] {
  const tags: string[] = [];
  for (const part of segments) {
    if (/^SA4E-\d+$/i.test(part)) tags.push('sa4e', part.toLowerCase());
    if (/^F[0-9]+$/i.test(part)) tags.push('feature', part.toLowerCase());
    if (/^(BRD|FSD|TDD|STP|STC|DPG|RLN|UG|RUN-LOG)/i.test(part)) tags.push(part.replace(/\..*$/, '').toLowerCase());
  }
  return tags;
}
/** 2) parent-folder fallback (BR-20..23): nearest non-denylisted ancestor folder. */
function parentFolderTags(segments: string[]): string[] {
  const dirs = segments.slice(0, -1);
  if (dirs.length === 0) return segments.length > 0 ? ['documents'] : []; // FSD TC-11 / STC UT-82
  const parent = [...dirs].reverse().find(d => !DRIVE_SEGMENT.test(d) && !FALLBACK_TAG_DENYLIST.has(d.toLowerCase()));
  return parent ? [parent.toLowerCase()] : [];
}
/** 3) content heuristics. */
const CONTENT_TAGS: ReadonlyArray<readonly [RegExp, string]> = [
  [/#### STORY/, 'user-story'], [/#### REQUIREMENT/, 'requirement'],
  [/## Acceptance Criteria/, 'acceptance-criteria'], [/## API Design/, 'api-design'],
  [/## Architecture/, 'architecture'], [/## Test Cases/, 'test-cases'], [/## Deployment/, 'deployment'],
];
function contentTags(content: string): string[] {
  return CONTENT_TAGS.filter(([pattern]) => pattern.test(content)).map(([, tag]) => tag);
}
/** 4) dedup (BR-22), case-insensitive, first spelling wins. */
function mergeTagsCaseInsensitive(tags: string[]): string[] {
  const seen = new Set<string>();
  return tags.filter((tag) => {
    const key = tag.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
/**
 * SA4E-337: Fallback tag extraction when LLM unavailable.
 * Derives tags from source file path + content heuristics, then persists them
 * with a race guard (never overwrite a client-enriched entry) and closes the
 * enrichment state so the entry never sticks at 'pending' (F4).
 *
 * A database failure is logged and RETHROWN (the task is then retried by the
 * worker) — it is never reported as a completed task. Only a MISSING
 * `enrichment_status` column (pre-migration 007) is tolerated.
 */
export async function fallbackTagExtraction(deps: TagEnrichmentDeps, task: PendingTask, payload: any): Promise<void> {
  const merged = extractFallbackTags(payload);
  try {
    const adapter = deps.engine.getAdapter();
    if (!(await applyFallbackTags(adapter, merged, task.entry_id))) {
      deps.logger.info({ entry_id: task.entry_id }, 'Fallback tag extraction skipped — entry no longer pending');
    } else {
      await closeEnrichmentState(adapter, task.entry_id, deps.logger);
      deps.logger.info({ entry_id: task.entry_id, tags: merged }, 'Fallback tag extraction applied');
    }
  } catch (err) {
    deps.logger.error({ err, entry_id: task.entry_id }, 'Fallback tag extraction failed');
    throw err;
  }
  await deps.repo.markCompleted(task.id);
}
/** Persist the tags; returns false when the race guard found the entry no longer pending. */
async function applyFallbackTags(
  adapter: ReturnType<TagEnrichmentDeps['engine']['getAdapter']>, merged: string[], entryId: number,
): Promise<boolean> {
  try {
    // F4: race guard — mirror the LLM path, only write while still pending.
    const updateResult = await adapter.runAsync(
      `UPDATE knowledge_entries SET tags = ? WHERE id = ? AND enrichment_status = 'pending'`,
      [merged.join(','), entryId],
    );
    return updateResult.changes > 0;
  } catch (err) {
    if (!isMissingColumnError(err)) throw err;
    // Legacy schema without enrichment_status (pre-migration 007): no race state to
    // guard — apply the tags unconditionally so the fallback still has effect.
    await adapter.runAsync(`UPDATE knowledge_entries SET tags = ? WHERE id = ?`, [merged.join(','), entryId]);
    return true;
  }
}
/** F4: mark done (conditional) so the entry never stays 'pending' when the LLM is down. */
async function closeEnrichmentState(
  adapter: ReturnType<TagEnrichmentDeps['engine']['getAdapter']>, entryId: number, logger: TagEnrichmentDeps['logger'],
): Promise<void> {
  try {
    await adapter.runAsync(
      `UPDATE knowledge_entries SET enrichment_status = 'done', enriched_by = 'fallback', enriched_at = ?
       WHERE id = ? AND enrichment_status = 'pending'`,
      [new Date().toISOString(), entryId],
    );
  } catch (err) {
    if (!isMissingColumnError(err)) throw err;
    logger.debug({ err, entry_id: entryId }, 'Fallback: enrichment_status close skipped (column does not exist)');
  }
}
