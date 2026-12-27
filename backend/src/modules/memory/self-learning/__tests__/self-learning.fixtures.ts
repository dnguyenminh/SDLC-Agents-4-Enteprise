/**
 * SA4E-474 shared fixtures: in-memory SQLite with the memory schema + generation tables +
 * entry_outcomes + kb_promotion_queue. Every LLM answer is scripted (no real model).
 */
import pino from 'pino';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { ensurePromotionQueueTable } from '../../promotion/scan-queue.js';
import { makeGenerationDb, seedEntry, FACT } from '../../generation/__tests__/gen-fixtures.js';

export const logger = pino({ level: 'silent' });
export { FACT };

const OUTCOMES_DDL = `CREATE TABLE IF NOT EXISTS entry_outcomes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entry_id INTEGER NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'fail', 'partial')),
  agent_name TEXT, context TEXT, created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE)`;

/** SQLite DB with every table the self-learning loop touches. */
export async function makeLearningDb(): Promise<SqliteAdapter> {
  const db = await makeGenerationDb();
  db.exec(OUTCOMES_DDL);
  await ensurePromotionQueueTable(db);
  return db;
}

/** Seed a promotion-eligible entry: USER scope, older than the 24 h minimum age. */
export async function seedOldEntry(db: SqliteAdapter, content = FACT, summary = 'cache ttl'): Promise<number> {
  const id = await seedEntry(db, content);
  await db.runAsync(
    "UPDATE knowledge_entries SET created_at = ?, summary = ?, scope = 'USER' WHERE id = ?",
    [new Date(Date.now() - 72 * 3600_000).toISOString(), summary, id]);
  return id;
}

/** Insert `n` citations of an entry made by distinct answers. */
export async function addCitations(db: SqliteAdapter, entryId: number, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await db.runAsync('INSERT INTO citations (entry_id, cited_by, context) VALUES (?, ?, ?)', [entryId, `answer:a${i}`, `doc.md#p${i}`]);
  }
}
