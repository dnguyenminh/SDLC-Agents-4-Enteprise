/**
 * SA4E-360 — SkeletonProvider facade (TDD §6.2, OI-2 cache, UC-360-01/04).
 *
 * Orchestrates: freshness sweep → corpus walk (secret-file excluded, SEC-360-01
 * #2) → ONE batched corpus query → global-budget render (SEC-360-02 #1) →
 * fallback ladder (BR-360-03) → module-priority truncation (BR-360-01).
 * The artifact cache is FRESHNESS-KEYED (no TTL): fingerprint = sorted
 * [relativePath, mtimeMs] pairs — unchanged fingerprint serves the cached
 * artifact, build skipped (OI-2). Absent bridge/index degrades (EF-5).
 */
import { logger } from '../../logger.js';
import { estimateTokenCount } from '../../pi-agent/prompt-compressor.js';
import { FileScanner } from '../../pi-agent/context-retrieval/file-scanner.js';
import { FsDirLister } from '../../pi-agent/context-retrieval/file-exclusion-filter.js';
import { FsContentReader, SymbolOutlineExtractor } from '../../pi-agent/context-retrieval/symbol-outline-extractor.js';
import { TokenCounter } from '../../pi-agent/context-retrieval/token-counter.js';
import { renderCorpusWithGlobalBudget, type CorpusFile } from './skeleton-renderer.js';
import { runFallbackLadder, moduleOf, type FallbackEntry, type FallbackOutcome } from './skeleton-fallback.js';
import { effectiveSkeletonCap } from './skeleton-hard-cap.js';
import { emitBuiltTo, fingerprintOf, sectionsArtifactOf } from './skeleton-provider-side.js';
import { SkeletonTruncator } from './skeleton-truncator.js';
import { isSecretFileName } from './secret-redaction.js';
import type { SkeletonBuildResult, SkeletonPart, SkeletonSections, IndexedFileInfo } from './skeleton-types.js';
import type { SymbolLocator } from './symbol-locator.js';
import type { IndexFreshnessChecker } from './index-freshness-checker.js';
import {
  degraded, toRelative, extName, detectLanguage, groupCorpusByPath, sort,
} from './skeleton-utils.js';

// Language detection moved to skeleton-utils.ts (BR-18) — re-exported so the
// public symbol stays at this path.
export { detectLanguage } from './skeleton-utils.js';

/** §8 scale bound — walked files per build (larger workspaces truncate). */
export const SKELETON_MAX_FILES = 2_000;
/** Skeleton cap = floor(0.70 × staticBudget) (BR-360-01, resolver-authoritative). */
export function skeletonCap(staticBudget: number): number {
  return Math.floor(0.70 * Math.max(0, staticBudget));
}

export interface SkeletonProviderDeps {
  locator: SymbolLocator;
  freshness: IndexFreshnessChecker;
  extractor?: SymbolOutlineExtractor;
  emit?: (event: string, payload: unknown) => void;
}

interface CacheEntry {
  fingerprint: string;
  /** SA4E-454 1D-4a: the cap the artifact was built with (nCtx tier). */
  cap: number;
  artifact: SkeletonSections;
  files: IndexedFileInfo[];
}

export class SkeletonProvider {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly extractor: SymbolOutlineExtractor;
  private readonly scanner = new FileScanner(new FsDirLister());

  constructor(private readonly deps: SkeletonProviderDeps) {
    this.extractor = deps.extractor ?? new SymbolOutlineExtractor(new TokenCounter(), new FsContentReader());
  }

  /** Single entry point consumed by createHost (measure==inject composition). */
  async getSections(
    root: string, staticBudget: number, modulePriorityOrder: readonly string[], nCtx?: number,
  ): Promise<SkeletonSections> {
    const started = Date.now();
    const cap = effectiveSkeletonCap(skeletonCap(staticBudget), nCtx); // SA4E-454 1D-4a
    const cached = this.cache.get(root);
    if (cached && cached.cap === cap && fingerprintOf(root, cached.files) === cached.fingerprint) {
      return cached.artifact; // OI-2: build skipped — index unchanged
    }
    const { artifact, files } = await this.build(root, staticBudget, cap, modulePriorityOrder);
    this.cache.set(root, { fingerprint: fingerprintOf(root, files), cap, artifact, files });
    emitBuiltTo(this.deps.emit, root, artifact, staticBudget, started);
    return artifact;
  }

  /** Test/ops hook — forces a rebuild on the next getSections (OI-2). */
  invalidate(root: string): void {
    this.cache.delete(root);
  }

  /** Walked source files of the workspace (secret files excluded, SEC-360-01 #2). */
  private walkSourceFiles(root: string): string[] {
    return this.scanner
      .listSourceFiles(root, { maxFiles: SKELETON_MAX_FILES })
      .map((abs) => toRelative(root, abs))
      .filter((rel) => !isSecretFileName(rel)); // UT-31
  }

  /** ONE batched corpus pass split into grammar files + fallback entries. */
  private async collectCorpus(walked: readonly string[]): Promise<{ grammar: CorpusFile[]; fallback: FallbackEntry[] }> {
    const byPath = groupCorpusByPath(await this.deps.locator.fetchSymbolCorpus());
    const grammar: CorpusFile[] = [];
    const fallback: FallbackEntry[] = [];
    for (const rel of walked) {
      const symbols = byPath.get(rel);
      if (symbols) grammar.push({ filePath: rel, module: moduleOf(rel), symbols });
      else if (detectLanguage(rel) === null) fallback.push({ relativePath: rel, language: extName(rel) });
      else grammar.push({ filePath: rel, module: moduleOf(rel), symbols: [] }); // header-only (not yet indexed)
    }
    return { grammar, fallback };
  }

  /** Global-budget render of the grammar corpus. */
  private renderGrammar(grammar: CorpusFile[], cap: number) {
    return renderCorpusWithGlobalBudget(grammar, cap, {
      renderFile: (filePath, symbols, maxTokens) => this.extractor.extractOutline(filePath, symbols as never, maxTokens),
      measure: estimateTokenCount,
    });
  }

  /** Fallback ladder with the remaining budget after the grammar render. */
  private async runFallback(root: string, fallback: FallbackEntry[], cap: number, measuredSoFar: number): Promise<FallbackOutcome> {
    let measured = measuredSoFar;
    return runFallbackLadder(root, fallback, () => cap - measured, (t) => { measured += t; }, {
      extractSignatures: (files) => this.deps.locator.extractSignatures(files),
      readHead: (absolute, maxLines) => new FsContentReader().readHead(absolute, maxLines),
      extractor: this.extractor,
      measure: estimateTokenCount,
      emit: this.deps.emit,
    });
  }

  /** Build wrapper: walk, then the checked body; NEVER throws (EF-5). */
  private async build(
    root: string,
    staticBudget: number,
    cap: number,
    priority: readonly string[]
  ): Promise<{ artifact: SkeletonSections; files: IndexedFileInfo[] }> {
    try {
      const walked = this.walkSourceFiles(root);
      if (walked.length === 0) return { artifact: degraded(), files: [] };
      return await this.buildChecked(root, walked, staticBudget, cap, priority);
    } catch (err) {
      logger.warn('PI_SKELETON_BUILD_FAILED', { error: (err as Error).message }); // fail-safe (EF-5)
      return { artifact: degraded(), files: [] };
    }
  }

  /** Build body: freshness sweep → corpus → render → fallback → truncate. */
  private async buildChecked(
    root: string,
    walked: string[],
    staticBudget: number,
    cap: number,
    priority: readonly string[]
  ): Promise<{ artifact: SkeletonSections; files: IndexedFileInfo[] }> {
    const files = walked.map((relativePath) => ({ relativePath }));
    // §2.2 step 3 — freshness sweep BEFORE the build (stat → hash → reindex).
    // DEGRADED ⇒ no skeleton (EF-3).
    const report = await this.deps.freshness.sweep(root, files);
    if (report.status === 'DEGRADED') {
      logger.warn('PI_SKELETON_INDEX_DEGRADED', { staleFiles: report.staleFiles.length });
      return { artifact: degraded(), files };
    }
    const { grammar, fallback } = await this.collectCorpus(walked);
    sort(grammar, priority);
    const rendered = this.renderGrammar(grammar, cap);
    const fallbackOutcome = await this.runFallback(root, fallback, cap, rendered.tokens);
    const result = this.truncate([...rendered.parts, ...fallbackOutcome.parts], cap, priority, staticBudget);
    return { artifact: sectionsArtifactOf(result, fallbackOutcome), files };
  }

  /** Module-priority truncation (BR-360-01) — truncator owns REJECT/DEGRADED. */
  private truncate(parts: readonly SkeletonPart[], cap: number, priority: readonly string[], staticBudget: number): SkeletonBuildResult {
    const derived = priority.length > 0 ? priority : [...new Set(parts.map((p) => p.module))]; // absent → insertion order
    const result = new SkeletonTruncator({ emit: this.deps.emit }).truncate(parts, cap, derived, staticBudget);
    return {
      skeletonContent: result.content,
      skeletonTokens: result.skeletonTokens,
      truncationApplied: result.truncationApplied,
      fallbackFiles: 0,
      skippedFiles: 0,
      gateDecision: result.gateDecision,
    };
  }

}
