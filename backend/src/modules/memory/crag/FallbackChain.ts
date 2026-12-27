/**
 * SA4E-470 AC-D.4 — the fallback sources after the KB semantic search, in the fixed order
 * search_symbols (code) -> kb_graph_query (graph). Each link is project-scoped and masked at source;
 * a link that fails is logged and reported in the trace as a failed attempt (never silent).
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { isMissingTableError } from '../../../database/errors/missing-relation.js';
import { extractKeyTerms } from '../generation/EnoughContextEvaluator.js';
import { executeGraphFallback } from '../dispatchers/graph-fallback.js';
import { getGovernedMasker } from '../security/GovernedMasker.js';
import type { CragItem, FallbackLink } from './models/CragTypes.js';
const logger = pino({ name: 'kb-crag' });
/** Max symbol rows returned by the code link. */
const SYMBOL_LIMIT = 8;
/** Max key terms OR-ed in the symbol query. */
const MAX_TERMS = 4;
/** Row of the symbol join. */
interface SymbolRow { id: string; name: string; kind: string; signature: string | null; start_line: number; end_line: number; relative_path: string | null }
/** Mask a text through the governed masker (fail closed: errors propagate). */
async function mask(text: string): Promise<string> {
  return (await getGovernedMasker().maskForStorage(text ?? '')).maskedText;
}
/** Lexical symbol search over the project's code index (the same index search_symbols reads). */
export function symbolLink(db: DatabaseAdapter, projectId: string): FallbackLink {
  return {
    name: 'search_symbols',
    async run(query: string): Promise<CragItem[]> {
      const terms = extractKeyTerms(query).slice(0, MAX_TERMS);
      if (terms.length === 0) return [];
      const where = terms.map(() => '(LOWER(s.name) LIKE ? OR LOWER(COALESCE(s.signature, \'\')) LIKE ?)').join(' OR ');
      const params = terms.flatMap((t) => [`%${t}%`, `%${t}%`]);
      try {
        const rows = await db.allAsync<SymbolRow>(
          `SELECT s.id, s.name, s.kind, s.signature, s.start_line, s.end_line, f.relative_path
             FROM code_symbol s LEFT JOIN source_file_revision f ON f.id = s.sfr_id
            WHERE s.project_id = ? AND (${where}) LIMIT ${SYMBOL_LIMIT}`, [projectId, ...params]);
        return Promise.all(rows.map((r) => toSymbolItem(r)));
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
        logger.warn('[kb-crag] code index tables absent — search_symbols link returns nothing');
        return [];
      }
    },
  };
}
async function toSymbolItem(r: SymbolRow): Promise<CragItem> {
  const path = r.relative_path ?? '';
  return {
    id: `symbol:${r.id}`, type: r.kind.toUpperCase(), origin: 'search_symbols', score: 0.5, source: path,
    summary: await mask(`${r.name} (${r.kind})`),
    content: await mask(`${r.signature ?? r.name} | ${path}:${r.start_line}-${r.end_line}`),
  };
}
/** KB graph label search (the shipped graph fallback, now a link of the chain for every query). */
export function graphLink(projectId: string, limit: number): FallbackLink {
  return {
    name: 'kb_graph_query',
    async run(query: string): Promise<CragItem[]> {
      const hits = await executeGraphFallback(query, limit, projectId);
      return Promise.all(hits.map(async (h) => ({
        id: `graph:${h.id}`, type: h.type, origin: 'kb_graph_query' as const, score: h.score, source: h.source,
        summary: await mask(h.summary), content: await mask(h.content),
      })));
    },
  };
}
/** The default chain in the fixed order. */
export function defaultFallbackChain(db: DatabaseAdapter, projectId: string, limit: number): FallbackLink[] {
  return [symbolLink(db, projectId), graphLink(projectId, limit)];
}
