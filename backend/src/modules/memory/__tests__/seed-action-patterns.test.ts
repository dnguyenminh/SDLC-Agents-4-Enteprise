import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import pino from 'pino';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { ACTION_PATTERN_SEEDS, ensureActionPatternSeeds } from '../seed-action-patterns.js';

describe('ensureActionPatternSeeds (in-process boot migration)', () => {
  let adapter: SqliteAdapter;
  const logger = pino({ level: 'silent' });

  beforeEach(async () => {
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    adapter.exec(`CREATE TABLE knowledge_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      content TEXT NOT NULL,
      summary TEXT NOT NULL,
      type TEXT NOT NULL,
      tier TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '',
      source TEXT,
      scope TEXT NOT NULL DEFAULT 'PROJECT',
      confidence REAL NOT NULL DEFAULT 1.0,
      access_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT,
      updated_at TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0
    )`);
  });

  afterEach(async () => {
    if (adapter.isConnected()) await adapter.disconnect();
  });

  it('inserts all seeds on first boot and skips cleanly on second boot (idempotent)', async () => {
    const first = await ensureActionPatternSeeds(adapter, logger);
    expect(first).toEqual({ inserted: ACTION_PATTERN_SEEDS.length, updated: 0, skipped: 0 });
    expect(await adapter.getRowCount('knowledge_entries')).toBe(ACTION_PATTERN_SEEDS.length);

    const second = await ensureActionPatternSeeds(adapter, logger);
    expect(second).toEqual({ inserted: 0, updated: 0, skipped: ACTION_PATTERN_SEEDS.length });
    expect(await adapter.getRowCount('knowledge_entries')).toBe(ACTION_PATTERN_SEEDS.length);
  });

  it('updates an existing seed row in place when content changes', async () => {
    await ensureActionPatternSeeds(adapter, logger);
    const updatedSeed = { ...ACTION_PATTERN_SEEDS[0], content: `${ACTION_PATTERN_SEEDS[0].content}\nExtra phrasing.` };
    const res = await ensureActionPatternSeeds(adapter, logger, [updatedSeed]);
    expect(res).toEqual({ inserted: 0, updated: 1, skipped: 0 });
    expect(await adapter.getRowCount('knowledge_entries')).toBe(ACTION_PATTERN_SEEDS.length);
  });
});
