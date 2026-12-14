/**
 * SA4E-454 — the side helpers of SkeletonProvider (fingerprint + PI_SKELETON_BUILT
 * telemetry), split out of skeleton-provider.ts for the 200-line file budget.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { FallbackOutcome } from './skeleton-fallback.js';
import type { IndexedFileInfo, SkeletonBuildResult, SkeletonSections } from './skeleton-types.js';

/**
 * SA4E-454 1D-4a — the sections artifact of a truncated build + its fallback
 * outcome (kept out of skeleton-fallback.ts: that file is already at its
 * function-length budget).
 */
export function sectionsArtifactOf(result: SkeletonBuildResult, outcome: FallbackOutcome): SkeletonSections {
  return {
    skeleton: {
      skeletonContent: result.skeletonContent,
      skeletonTokens: result.skeletonTokens,
      truncationApplied: result.truncationApplied,
      fallbackFiles: outcome.fallbackFiles,
      skippedFiles: outcome.skippedFiles,
      gateDecision: result.gateDecision,
    },
  };
}

/** OI-2 fingerprint: sorted [relativePath, round(mtimeMs)] pairs of files. */
export function fingerprintOf(root: string, files: readonly IndexedFileInfo[]): string {
  const pairs: Array<[string, number]> = [];
  for (const f of files) {
    try {
      const stat = fs.statSync(path.join(root, f.relativePath.replaceAll('/', path.sep)));
      pairs.push([f.relativePath, Math.round(stat.mtimeMs)]);
    } catch {
      pairs.push([f.relativePath, -1]); // vanished since the build
    }
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
  return JSON.stringify(pairs);
}

/** PI_SKELETON_BUILT — counts/decisions only, never code content (TDD §11). */
export function emitBuiltTo(
  emit: ((event: string, payload: unknown) => void) | undefined,
  root: string,
  artifact: SkeletonSections,
  staticBudget: number,
  started: number,
): void {
  emit?.('PI_SKELETON_BUILT', {
    workspaceRoot: root,
    files: (artifact.skeleton.skeletonContent.match(/^\/\/ /gm) ?? []).length,
    symbols: (artifact.skeleton.skeletonContent.match(/\n/g) ?? []).length,
    skeletonTokens: artifact.skeleton.skeletonTokens,
    staticBudget,
    fallbackFiles: artifact.skeleton.fallbackFiles,
    skippedFiles: artifact.skeleton.skippedFiles,
    gateDecision: artifact.skeleton.gateDecision,
    durationMs: Date.now() - started,
  });
}
