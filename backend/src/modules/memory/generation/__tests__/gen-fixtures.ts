/**
 * Shared fixtures of the SA4E-462 generation tests: an in-memory SQLite with
 * the memory schema + migration 022 tables, a fake LLM and context segments.
 * No real LLM is ever called — every answer here is scripted.
 */
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { MEMORY_SCHEMA } from '../../schema/index.js';
import { SQLITE_VERSION_22_STATEMENTS } from '../../migrations/022-generation-tables-ddl.js';
import type { LLMService } from '../../llm/LLMService.js';
import type { RetrievedContextSegment } from '../types.js';
export const PROJECT = 'proj-gen';
export const FACT = 'The generation cache TTL is 300 seconds for every answer in the project.';
/** In-memory DB: knowledge_entries + citations + generation_* + memory_audit. */
export async function makeGenerationDb(): Promise<SqliteAdapter> {
  const db = new SqliteAdapter(':memory:');
  await db.connect();
  db.exec(MEMORY_SCHEMA);
  for (const statement of SQLITE_VERSION_22_STATEMENTS) db.exec(statement);
  return db;
}
/** Seed one knowledge entry and return its id (the FK target of citations). */
export async function seedEntry(db: SqliteAdapter, content = FACT): Promise<number> {
  const result = await db.runAsync(
    `INSERT INTO knowledge_entries (content, summary, type, project_id) VALUES (?, ?, 'DECISION', ?)`,
    [content, 'cache ttl', PROJECT],
  );
  return Number(result.lastInsertRowid);
}
/** A labelled Wave 2 segment (BR-W2-07 source label present). */
export function segment(entryId: number, content = FACT): RetrievedContextSegment {
  return {
    content, disclosure_level: 'full',
    source: { source_file: 'docs/cache.md', page_or_heading: 'TTL', chunk_id: 1, entry_id: entryId },
  };
}
/** The scripted fake LLM: sufficiency verdicts + a cited generation answer. */
export function fakeLlm(opts: { sufficient: boolean; entryId: number }): LLMService {
  return {
    isAvailable: async () => true,
    complete: async (messages: Array<{ content: string }>) => {
      const prompt = messages.map((m) => m.content).join('\n');
      if (prompt.includes('Đánh giá context')) {
        return { content: JSON.stringify({ sufficient: opts.sufficient, reason: 'scripted', missing_info: 'x' }) };
      }
      return { content: `${FACT} [${opts.entryId}]` };
    },
  } as unknown as LLMService;
}
