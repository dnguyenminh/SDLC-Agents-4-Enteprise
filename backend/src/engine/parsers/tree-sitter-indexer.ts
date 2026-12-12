/**
 * Tree-sitter indexer — parses files and persists their symbols/relationships.
 *
 * SA4E-454: one bad file must NEVER abort a whole index run — indexFileGuarded
 * catches a per-file failure OUTSIDE the per-file transaction so the batch
 * continues with the next file.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { GrammarRegistry } from './grammar-registry.js';
import { extractSymbols } from './signature-extractor.js';
import type { ParseResult, IndexResult, ILanguageParser } from './types.js';
import { storeResults, storeRegexResults, extractAndStoreBodies } from './indexer/storage.js';
import { DependencyResolver } from './dependency-resolver.js';
import { DEFAULT_PARSER_CONFIG } from './grammars/grammar-config-loader.js';
import { reclassifyJavaSymbols } from './java-reclassifier.js';
import { emptyResult, fullTextFallback } from './tree-sitter-full-text.js';
import pino from 'pino';

const logger = pino({ name: 'tree-sitter-indexer' });

export async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`parse-timeout:${label}`)), ms); });
  try { return await Promise.race([p, timeout]); }
  finally { if (timer) clearTimeout(timer); }
}

/** Extensions indexed through the full-text fallback (Tier B). */
const TIER_B_EXTENSIONS = new Set(['xml','sql','properties','yml','yaml','html','css']);

/** File extension → language key used by the regex fallback. */
const EXT_LANGUAGE_MAP: Record<string, string> = {
  '.ts': 'typescript', '.tsx': 'typescript', '.js': 'javascript', '.jsx': 'javascript',
  '.py': 'python', '.kt': 'kotlin', '.kts': 'kotlin', '.java': 'java', '.go': 'go', '.rs': 'rust',
  '.cls': 'apex', '.trigger': 'apex', '.jsp': 'java',
  // ── NEW language routing (SA4E-225) ──
  '.scala': 'scala', '.c': 'c', '.h': 'c', '.cpp': 'cpp', '.hpp': 'cpp',
  '.cs': 'csharp', '.rb': 'ruby', '.php': 'php', '.swift': 'swift',
  '.sh': 'bash', '.ps1': 'powershell',
};

/** Outcome of reading a file from disk. */
type ReadOutcome =
  | { ok: true; source: string }
  | { ok: false; reason: 'too-large' | 'error' };

/** Outcome of the parse step: a parsed result or a degraded result. */
type ParseOutcome =
  | { parsed: ParseResult; method: 'tree-sitter' }
  | { degraded: IndexResult };

export class TreeSitterIndexer {
  private registry: GrammarRegistry;
  private adapter: DatabaseAdapter;
  private maxFileSize: number;
  private depResolver: DependencyResolver;
  private workspace: string;
  private timeoutPerFile: number;

  constructor(
    registry: GrammarRegistry,
    adapter: DatabaseAdapter,
    maxFileSize: number = 1_048_576,
    workspace: string = '',
    timeoutPerFile: number = DEFAULT_PARSER_CONFIG.timeoutPerFile,
  ) {
    this.registry = registry;
    this.adapter = adapter;
    this.maxFileSize = maxFileSize;
    this.depResolver = new DependencyResolver();
    this.workspace = workspace;
    this.timeoutPerFile = timeoutPerFile;
  }

  async indexFile(filePath: string, relativePath: string, projectId: string): Promise<IndexResult> {
    const startTime = Date.now();
    const read = this.readSource(filePath);
    if (!read.ok) {
      if (read.reason === 'too-large') {
        return await fullTextFallback(this.adapter, filePath, relativePath, projectId, startTime);
      }
      return emptyResult(relativePath, Date.now() - startTime, 'regex-fallback');
    }
    const source = read.source;
    const ext = path.extname(filePath).toLowerCase().slice(1);
    if (TIER_B_EXTENSIONS.has(ext)) {
      return await fullTextFallback(this.adapter, filePath, relativePath, projectId, startTime, source);
    }
    const parser = await this.registry.getParser(filePath);
    if (!parser) return await this.regexFallback(filePath, relativePath, projectId, startTime);
    const outcome = await this.parseWithTimeout(parser, source, relativePath, filePath, projectId, startTime);
    if ('degraded' in outcome) return outcome.degraded;
    return await this.persistParsed(outcome.parsed, 'tree-sitter', source, relativePath, projectId, startTime);
  }

  /** Read the file content; reports whether it is too large or unreadable. */
  private readSource(filePath: string): ReadOutcome {
    try {
      const stat = fs.statSync(filePath);
      if (stat.size > this.maxFileSize) return { ok: false, reason: 'too-large' };
      return { ok: true, source: fs.readFileSync(filePath, 'utf-8') };
    } catch {
      return { ok: false, reason: 'error' };
    }
  }

  /** Parse with the per-file timeout; degrade gracefully on timeout/failure. */
  private async parseWithTimeout(
    parser: ILanguageParser, source: string, relativePath: string,
    filePath: string, projectId: string, startTime: number,
  ): Promise<ParseOutcome> {
    try {
      const parsePromise = Promise.resolve().then(() => parser.parse(source, relativePath));
      const parsed = await withTimeout(parsePromise, this.timeoutPerFile, relativePath);
      return { parsed, method: 'tree-sitter' };
    } catch (err) {
      // Distinguish timeout from other errors
      if (err instanceof Error && err.message.includes('parse-timeout')) {
        logger.warn({ err, relativePath }, '[indexer] parse timeout — degrading gracefully');
        return { degraded: emptyResult(relativePath, Date.now() - startTime, 'timeout-degraded') };
      }
      logger.warn({ err, relativePath }, '[indexer] parse failed/timeout — fallback to full-text');
      return {
        degraded: await fullTextFallback(this.adapter, filePath, relativePath, projectId, startTime, source),
      };
    }
  }

  /** Persist the parsed symbols/relationships of one file. */
  private async persistParsed(
    parsed: ParseResult, method: 'tree-sitter', source: string,
    relativePath: string, projectId: string, startTime: number,
  ): Promise<IndexResult> {
    const result = path.extname(relativePath).toLowerCase() === '.java'
      ? reclassifyJavaSymbols(source, parsed)
      : parsed;
    const symbolIds = await storeResults(this.adapter, relativePath, result, projectId);
    await extractAndStoreBodies(this.adapter, relativePath, source, result, symbolIds, projectId);
    const dependencies = this.depResolver.resolve(source, relativePath, this.workspace);
    return {
      filePath: relativePath, symbolCount: result.symbols.length,
      relationshipCount: result.relationships.length, parseErrors: result.errors.length,
      duration: Date.now() - startTime, method, dependencies,
    };
  }

  async indexFiles(files: { absolutePath: string; relativePath: string }[], projectId: string): Promise<IndexResult[]> {
    const results: IndexResult[] = [];
    for (const file of files) {
      results.push(await this.indexFileGuarded(file, projectId));
    }
    return results;
  }

  /**
   * SA4E-454 — last-resort guard: one bad file must NEVER abort a whole index run.
   *
   * The per-file transaction (storeResults) still propagates its error so the
   * transaction rolls back (SA4E-104: on PostgreSQL an error aborts the whole
   * transaction, a try/catch INSIDE it could not recover). The error is caught
   * HERE, outside that transaction: the file is skipped (its transaction is
   * already rolled back, so it is re-indexed on the next cycle) and the batch
   * continues with the next file.
   */
  private async indexFileGuarded(
    file: { absolutePath: string; relativePath: string }, projectId: string,
  ): Promise<IndexResult> {
    try {
      return await this.indexFile(file.absolutePath, file.relativePath, projectId);
    } catch (err) {
      logger.error({ err, file: file.relativePath }, '[indexer] file index failed — skipping file (index run continues)');
      return emptyResult(file.relativePath, 0, 'regex-fallback');
    }
  }

  private async regexFallback(filePath: string, relativePath: string, projectId: string, startTime: number): Promise<IndexResult> {
    try {
      const source = fs.readFileSync(filePath, 'utf-8');
      const symbols = extractSymbols(source, this.extToLanguage(path.extname(filePath).toLowerCase()));
      if (symbols.length > 0) await storeRegexResults(this.adapter, relativePath, symbols, projectId);
      const dependencies = this.depResolver.resolve(source, relativePath, this.workspace);
      return { filePath: relativePath, symbolCount: symbols.length, relationshipCount: 0, parseErrors: 0, duration: Date.now() - startTime, method: 'regex-fallback', dependencies };
    } catch {
      return emptyResult(relativePath, Date.now() - startTime, 'regex-fallback');
    }
  }

  private extToLanguage(ext: string): string {
    return EXT_LANGUAGE_MAP[ext] ?? 'generic';
  }
}
