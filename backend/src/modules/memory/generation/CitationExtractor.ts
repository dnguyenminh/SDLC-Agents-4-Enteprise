/**
 * CitationExtractor — `[entry_id]` marker extraction + validation + persistence
 * (SA4E-462, TDD §3.6, §4.1, §6.2, §7.6). A citation is VALID only when the
 * marker maps to a context segment with a trusted label AND the surrounding
 * quote appears verbatim in that segment (normalized whitespace). Invalid
 * markers are stripped from the answer with a warning — never a silent pass
 * (TC-208/210/212). Persistence is idempotent (upsert), FK-miss tolerant and
 * per-row fault isolated (TC-209/213/314).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { RetrievedContextSegment, Citation, InvalidCitation } from './types.js';
import { hasTrustedLabel } from './PromptBuilder.js';
import { entityOverlapEvidence } from './citation-evidence.js';
import { maskForEmbedding } from '../security/GovernedMasker.js';

export interface CitationValidation {
  valid: Citation[];
  invalid: InvalidCitation[];
  cleanedAnswer: string;
  warnings: string[];
}

export interface PersistOutcome { persisted: number; warnings: string[]; }

const MARKER_RE = /\[([^\][\s]{1,64})\]/g;

function normalizeWhitespace(text: string): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}
/** Normalize + close the gap a removed [id] marker leaves before punctuation. */
function normalizeQuote(text: string): string {
  return normalizeWhitespace(text).replace(/\s+([.,;:!?])/g, '$1');
}

/** Start index of the sentence that ends at `text.length` (`. ` or newline). */
function sentenceStartOf(text: string): number {
  return Math.max(text.lastIndexOf('. '), text.lastIndexOf('\n')) + 1;
}
/**
 * The sentence the marker cites — the candidate verbatim quote. A marker
 * written AFTER the sentence's period (`... seconds. [3]`) cites the sentence
 * before it; a mid-sentence marker cites the sentence around it. The marker
 * itself is never part of the quote (it would never match the segment).
 */
function quoteAround(answer: string, markerStart: number): string {
  const before = answer.slice(0, markerStart).trimEnd();
  if (before.endsWith('.')) {
    const body = before.slice(0, -1);
    const start = sentenceStartOf(body);
    return normalizeQuote(body.slice(start).replace(MARKER_RE, ' ') + '.');
  }
  const start = sentenceStartOf(before);
  const after = answer.indexOf('. ', markerStart);
  const end = after === -1 ? answer.length : after + 1;
  return normalizeQuote(answer.slice(start, end).replace(MARKER_RE, ' '));
}/** Build the `file#page/heading, chunk N` verify string (TC-406). */
export function citationContext(segment: RetrievedContextSegment): string {
  const src = segment.source;
  const file = src?.source_file ?? 'UNKNOWN';
  const where = src?.page_or_heading ? `#${src.page_or_heading}` : '';
  const chunk = src?.chunk_id !== null && src?.chunk_id !== undefined ? `, chunk ${src.chunk_id}` : '';
  return `${file}${where}${chunk}`;
}

/** Validate one marker against the context segments. */
function validateMarker(
  marker: string, segments: readonly RetrievedContextSegment[], quote: string,
): { citation?: Citation; invalid?: InvalidCitation } {
  if (!/^\d+$/.test(marker)) return { invalid: { marker, reason: 'malformed' } };
  const entryId = Number(marker);
  const segment = segments.find((s) => s.source?.entry_id === entryId);
  if (!segment) return { invalid: { marker, entryId, reason: 'not_in_context' } };
  if (!hasTrustedLabel(segment)) return { invalid: { marker, entryId, reason: 'no_source_label' } };
  const content = normalizeWhitespace(segment.content);
  if (!content.includes(quote) || quote.length < 8) {
    return { invalid: { marker, entryId, reason: 'quote_not_found' } };
  }
  return {
    citation: {
      index: 0, entryId, chunkId: segment.source?.chunk_id ?? null,
      sourceFile: segment.source?.source_file ?? null,
      page: parsePage(segment.source?.page_or_heading),
      quote, context: citationContext(segment), matchType: 'verbatim',
    },
  };
}

/**
 * Secondary tier (SA4E-459): when verbatim validation fails on a paraphrase or
 * cross-language answer, accept ONLY if the cited entry_id is in the retrieved
 * context with a trusted label AND the answer sentence shares strict verifiable
 * tokens/numbers with that segment. The quote stored is a VERBATIM sentence
 * from the segment, so downstream audits still carry grounded evidence.
 */
function entityOverlapFallback(
  marker: string, entryId: number, quote: string,
  segments: readonly RetrievedContextSegment[],
): Citation | undefined {
  const segment = segments.find((s) => s.source?.entry_id === entryId);
  if (!segment || !hasTrustedLabel(segment)) return undefined;
  const evidence = entityOverlapEvidence(quote, segment.content);
  if (!evidence) return undefined;
  return {
    index: 0, entryId, chunkId: segment.source?.chunk_id ?? null,
    sourceFile: segment.source?.source_file ?? null,
    page: parsePage(segment.source?.page_or_heading),
    quote: evidence.evidenceQuote, context: citationContext(segment),
    matchType: 'entity_overlap',
  };
}

function parsePage(pageOrHeading: string | null | undefined): number | null {
  const match = /page:(\d+)/.exec(pageOrHeading ?? '');
  return match ? Number(match[1]) : null;
}

export class CitationExtractor {
  /**
   * Extract + validate markers, then strip every invalid marker from the
   * answer (BR-W4-05: 0 fabricated citations survive, M2=0).
   */
  extractAndValidate(
    answer: string, segments: readonly RetrievedContextSegment[],
  ): CitationValidation {
    const valid: Citation[] = [];
    const invalid: InvalidCitation[] = [];
    const warnings: string[] = [];
    let cleaned = answer;
    for (const match of [...answer.matchAll(MARKER_RE)]) {
      const quote = quoteAround(answer, match.index ?? 0);
      const result = validateMarker(match[1], segments, quote);
      // Secondary tier ONLY after verbatim fails with an in-context entry_id.
      const fallback = result.citation ? undefined
        : /^\d+$/.test(match[1]) && result.invalid?.reason === 'quote_not_found'
          ? entityOverlapFallback(match[1], Number(match[1]), quote, segments)
          : undefined;
      const citation = result.citation ?? fallback;
      if (citation) valid.push(citation);
      else {
        invalid.push(result.invalid!);
        warnings.push(`citation removed: ${result.invalid!.reason}`);
        cleaned = cleaned.split(match[0]).join('');
      }
    }
    const indexed = valid.map((c, i) => ({ ...c, index: i + 1 }));
    // A stripped marker leaves a gap before the punctuation it preceded ("seconds [1]." -> "seconds .").
    if (invalid.length > 0) cleaned = cleaned.replace(/[ \t]+([.,;:!?])/g, '$1');
    return { valid: indexed, invalid, cleanedAnswer: cleaned, warnings };
  }

  /**
   * Persist citations: `citations` (cited_by = answer:{uuid}, upsert) + the
   * v022 `generation_citations` audit trail. FK-miss / row failures are
   * isolated per row — the remaining citations still persist (TC-209/213).
   */
  async persistCitations(
    db: DatabaseAdapter, answerId: string, projectId: string, citations: readonly Citation[],
  ): Promise<PersistOutcome> {
    const warnings: string[] = [];
    let persisted = 0;
    for (const citation of citations) {
      try {
        const exists = await db.getAsync<{ id: number }>(
          'SELECT id FROM knowledge_entries WHERE id = ?', [citation.entryId],
        );
        if (!exists) {
          warnings.push(`citation skipped: entry ${citation.entryId} not_in_db`);
          continue;
        }
        await this.insertCitation(db, answerId, projectId, citation);
        persisted++;
      } catch (err) {
        warnings.push(`citation insert failed: ${err instanceof Error ? err.message.slice(0, 64) : 'db_error'}`);
      }
    }
    return { persisted, warnings };
  }

  /** One citation → both tables, idempotent (UNIQUE upsert — TC-314). */
  private async insertCitation(
    db: DatabaseAdapter, answerId: string, projectId: string, citation: Citation,
  ): Promise<void> {
    const citedBy = `answer:${answerId}`;
    const context = await maskForEmbedding(citation.context); // AC-H.7: no PII/secret in citations.context
    await db.runAsync(
      `INSERT INTO citations (entry_id, cited_by, context) VALUES (?, ?, ?)
       ON CONFLICT (entry_id, cited_by, context) DO NOTHING`,
      [citation.entryId, citedBy, context],
    );
    await db.runAsync(
      `INSERT INTO generation_citations
         (generation_id, entry_id, chunk_id, source_file, page_number, quote, citation_index, project_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [answerId, String(citation.entryId), citation.chunkId != null ? String(citation.chunkId) : null,
        citation.sourceFile ?? null, citation.page ?? null, citation.quote,
        citation.index, projectId],
    );
  }
}
