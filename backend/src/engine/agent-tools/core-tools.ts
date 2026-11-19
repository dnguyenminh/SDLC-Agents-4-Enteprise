/** SA4E-420 — The 4 core agent tools over the pinned snapshot (16K Doc §7).
 *  search_symbols (hybrid) / get_file_skeleton / read_code_block (≤120 lines) /
 *  query_call_graph (CALLERS|CALLEES|IMPLEMENTATIONS). Compact DSL output,
 *  session pinning mandatory, args validated against the 417 schemas. */

import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { validateToolArgs } from '../security/tool-schemas.js';
import { SnapshotRetrievalService } from '../retrieval/snapshot-retrieval.js';
import type { EvidenceKind } from '../retrieval/retrieval-types.js';
import { collectFiltered, DEFAULT_EMBED_MODEL, type EmbedModel } from './symbol-search.js';
import { queryNeighbours, type GraphDirection } from './call-graph-query.js';
import {
  assertSessionPin,
  dslHeader,
  estimateTokens,
  newResultId,
  type SearchSymbolsArgs,
  type SessionPin,
  type SymbolEntry,
  type ToolResult,
} from './tool-context.js';

export const MAX_READ_LINES = 120;

export type { SearchSymbolsArgs, SymbolEntry } from './tool-context.js';
export { MAX_GRAPH_NODES } from './call-graph-query.js';
export { vectorFailureLogger } from './symbol-search.js';

export class CoreAgentTools {
  constructor(
    private readonly db: QueryDatabaseAdapter,
    private readonly retrieval: SnapshotRetrievalService,
    private readonly embedFn: (text: string) => Buffer | Promise<Buffer>,
    private readonly sourceLoader: (relativePath: string) => Promise<string>,
    private readonly embedModel: EmbedModel | (() => EmbedModel) = DEFAULT_EMBED_MODEL,
  ) {}

  /** Hybrid BM25 + vector search, RRF-fused, snapshot-pinned, DSL output. */
  async searchSymbols(pin: SessionPin, args: SearchSymbolsArgs, offset = 0): Promise<ToolResult<SymbolEntry[]>> {
    const v = validateToolArgs('search_symbols', { ...args });
    if (!v.valid) throw new Error(`INVALID_ARGS: ${v.errors.join('; ')}`);
    await assertSessionPin(this.retrieval, pin);
    const size = args.limit ?? 10;
    const deps = { db: this.db, retrieval: this.retrieval, embedFn: this.embedFn, model: this.embedModel };
    const all = await collectFiltered(deps, pin.index_snapshot_id, args, offset + size + 1);
    const page = all.slice(offset, offset + size);
    const truncated = all.length > offset + size;
    const dslLines = [
      dslHeader('SYMBOLS', page.length, 0),
      ...page.map((e) =>
        `# [${e.kind.toUpperCase()}] ${e.name} | ${e.filePath}:${e.startLine}-${e.endLine} (body: ${e.bodyTokens} tok)\n   Sig: ${e.signature}`),
    ];
    const dsl = dslLines.join('\n');
    return {
      resultId: newResultId(),
      summary: `${page.length} symbols for "${args.query}"`,
      dsl,
      data: page,
      evidenceIds: page.map((e) => e.chunkId),
      truncated,
      nextPageCursor: truncated ? `offset:${offset + page.length}` : undefined,
      budgetUsedTokens: estimateTokens(dsl),
    };
  }

  /** Skeleton-only: containers + member signatures, NO bodies. */
  async getFileSkeleton(pin: SessionPin, fp: string): Promise<ToolResult<Array<{ kind: string; name: string; signature: string; startLine: number; endLine: number }>>> {
    const v = validateToolArgs('get_file_skeleton', { file_path: fp });
    if (!v.valid) throw new Error(`INVALID_ARGS: ${v.errors.join('; ')}`);
    const safePath = v.sanitized.file_path as string; // SEC-05: use the validated value
    await assertSessionPin(this.retrieval, pin);
    const rows = await this.db.allAsync<any>(
      `SELECT s.id, s.name, s.kind, s.signature, s.start_line, s.end_line
       FROM code_symbol s
       JOIN source_file_revision f ON f.id = s.sfr_id
       JOIN code_index_snapshot snap ON snap.commit_id = f.commit_id AND snap.repository_id = f.repository_id
       WHERE snap.id = ? AND s.snapshot_id = snap.id AND f.relative_path = ?
       ORDER BY s.start_line`,
      [pin.index_snapshot_id, safePath],
    );
    const dslLines = [dslHeader('SKELETON LINES', rows.length, 0)];
    for (const r of rows) {
      dslLines.push(`# [${r.kind.toUpperCase()}] ${r.name} | ${fp}:${r.start_line}-${r.end_line}`);
      if (r.signature) dslLines.push(`   Sig: ${r.signature}`);
    }
    const dsl = dslLines.join('\n');
    return {
      resultId: newResultId(),
      summary: `${rows.length} skeleton entries for ${fp}`,
      dsl,
      data: rows.map((r) => ({ kind: r.kind, name: r.name, signature: r.signature ?? '', startLine: r.start_line, endLine: r.end_line })),
      evidenceIds: rows.map((r) => r.id),
      truncated: false,
      budgetUsedTokens: estimateTokens(dsl),
    };
  }

  /** Read specific lines — max 120 lines/turn (16K Doc §7). */
  async readCodeBlock(pin: SessionPin, fp: string, start: number, end: number): Promise<ToolResult<{ content: string }>> {
    const v = validateToolArgs('read_code_block', { file_path: fp, start_line: start, end_line: end });
    if (!v.valid) throw new Error(`INVALID_ARGS: ${v.errors.join('; ')}`);
    if (end - start + 1 > MAX_READ_LINES) {
      throw new Error(`LINE_RANGE_EXCEEDED: ${end - start + 1} > ${MAX_READ_LINES} lines/turn — narrow the range`);
    }
    await assertSessionPin(this.retrieval, pin);
    const source = await this.sourceLoader(v.sanitized.file_path as string);
    const lines = source.split('\n');
    const slice = lines.slice(start - 1, end).filter((l) => l !== undefined);
    const dsl = `[CODE BLOCK ${fp}:${start}-${end} | LINES: ${slice.length}]\n${slice.join('\n')}`;
    const truncated = end - start + 1 === MAX_READ_LINES;
    return {
      resultId: newResultId(),
      summary: `${slice.length} lines of ${fp}`,
      dsl,
      data: { content: slice.join('\n') },
      evidenceIds: [],
      truncated,
      nextPageCursor: truncated ? `lines:${end + 1}-${Math.min(end + MAX_READ_LINES, lines.length)}` : undefined,
      budgetUsedTokens: estimateTokens(dsl),
    };
  }

  /** direction: CALLERS (incoming) | CALLEES (outgoing) | IMPLEMENTATIONS (inheritors). */
  async queryCallGraph(
    pin: SessionPin,
    symbolId: string,
    direction: GraphDirection,
  ): Promise<ToolResult<Array<{ id: string; name: string; kind: string; evidence: EvidenceKind }>>> {
    const v = validateToolArgs('query_call_graph', { symbol_id: symbolId });
    if (!v.valid) throw new Error(`INVALID_ARGS: ${v.errors.join('; ')}`);
    await assertSessionPin(this.retrieval, pin);
    const { nodes, truncated } = await queryNeighbours(this.db, pin.index_snapshot_id, symbolId, direction);
    const dslLines = [dslHeader(`${direction} NODES`, nodes.length, 0)];
    for (const n of nodes) {
      dslLines.push(`# [${n.kind.toUpperCase()}] ${n.name} (${n.evidence}) | ${n.id}`);
    }
    const dsl = dslLines.join('\n');
    return {
      resultId: newResultId(),
      summary: `${nodes.length} ${direction.toLowerCase()} of ${symbolId}`,
      dsl,
      data: nodes.map(({ relId: _rel, ...n }) => n),
      evidenceIds: nodes.map((n) => n.relId),
      truncated,
      budgetUsedTokens: estimateTokens(dsl),
    };
  }
}
