/**
 * SA4E-474 unit tests — AC-H.2 (scores vary with real signals, no constants), AC-H.6 (counters),
 * AC-H.7 (dimensions are numbers only), score writer upsert.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { computeDimensions, totalScore } from '../QualityScorer.js';
import { loadSignals, scoreEntry } from '../QualityScoreWriter.js';
import { getSelfLearningStats } from '../SelfLearningStats.js';
import { QualityDimensionsSchema, type QualitySignals } from '../models/SelfLearning.js';
import { addCitations, makeLearningDb, seedOldEntry } from './self-learning.fixtures.js';

const base: QualitySignals = { citations: 0, distinctCitedBy: 0, successes: 0, outcomes: 0, accessCount: 0, ageDays: 0, contentChars: 0 };

describe('QualityScorer (AC-H.2)', () => {
  it('different signal sets give different dimensions and totals', () => {
    const weak = computeDimensions(base);
    const strong = computeDimensions({ ...base, citations: 5, distinctCitedBy: 4, successes: 4, outcomes: 4, accessCount: 10, contentChars: 500 });
    expect(strong).not.toEqual(weak);
    expect(totalScore(strong)).toBeGreaterThan(totalScore(weak));
    expect(totalScore(strong)).toBeLessThanOrEqual(100);
    expect(totalScore(weak)).toBeGreaterThanOrEqual(0);
  });
  it.each([
    ['citation', { citations: 3, distinctCitedBy: 3 }], ['outcome', { successes: 5, outcomes: 5 }],
    ['usage', { accessCount: 7 }], ['substance', { contentChars: 300 }],
  ])('dimension %s reacts to its own signal only', (dim, over) => {
    const a = computeDimensions(base) as Record<string, number>;
    const b = computeDimensions({ ...base, ...over }) as Record<string, number>;
    expect(b[dim]).toBeGreaterThan(a[dim]);
  });
  it('recency decays with age and every dimension stays in [0, 100]', () => {
    expect(computeDimensions({ ...base, ageDays: 365 }).recency).toBeLessThan(computeDimensions({ ...base, ageDays: 1 }).recency);
    const wild = computeDimensions({ citations: 1e6, distinctCitedBy: 1e6, successes: 1e6, outcomes: 1e6, accessCount: 1e6, ageDays: -5, contentChars: 1e9 });
    expect(QualityDimensionsSchema.safeParse(wild).success).toBe(true);
  });
  it('failed outcomes lower the outcome dimension below the neutral prior', () => {
    expect(computeDimensions({ ...base, outcomes: 4, successes: 0 }).outcome).toBeLessThan(computeDimensions(base).outcome);
  });
});

describe('QualityScoreWriter + stats (SQLite)', () => {
  let db: Awaited<ReturnType<typeof makeLearningDb>>;
  beforeEach(async () => { db = await makeLearningDb(); });

  it('scores two entries with different signals into different rows and syncs knowledge_entries.quality_score', async () => {
    const a = await seedOldEntry(db);
    const b = await seedOldEntry(db, 'short');
    await addCitations(db, a, 4);
    await db.runAsync('UPDATE knowledge_entries SET access_count = 9 WHERE id = ?', [a]);
    const ra = await scoreEntry(db, a);
    const rb = await scoreEntry(db, b);
    expect(ra!.totalScore).toBeGreaterThan(rb!.totalScore);
    const rows = await db.allAsync<{ entry_id: number; total_score: number; dimensions: string }>('SELECT * FROM quality_scores ORDER BY entry_id');
    expect(rows).toHaveLength(2);
    expect(rows[0].dimensions).not.toBe(rows[1].dimensions);
    const ke = await db.getAsync<{ quality_score: number }>('SELECT quality_score FROM knowledge_entries WHERE id = ?', [a]);
    expect(ke!.quality_score).toBe(ra!.totalScore);
  });
  it('re-scoring upserts (one row per entry) and returns null for an unknown entry', async () => {
    const a = await seedOldEntry(db);
    await scoreEntry(db, a);
    await addCitations(db, a, 3);
    await scoreEntry(db, a);
    expect(await db.allAsync('SELECT 1 FROM quality_scores')).toHaveLength(1);
    expect(await scoreEntry(db, 99999)).toBeNull();
    expect(await loadSignals(db, 99999)).toBeNull();
  });
  it('dimensions column holds numbers only — a PII-bearing entry cannot leak into it (AC-H.7)', async () => {
    const a = await seedOldEntry(db, 'contact jane.doe@example.com card 4111 1111 1111 1111');
    await scoreEntry(db, a);
    const row = await db.getAsync<{ dimensions: string }>('SELECT dimensions FROM quality_scores WHERE entry_id = ?', [a]);
    const parsed = QualityDimensionsSchema.parse(JSON.parse(row!.dimensions));
    expect(Object.values(parsed).every((v) => typeof v === 'number')).toBe(true);
    expect(row!.dimensions).not.toMatch(/jane|4111|@/);
  });
  it('stats: the four counters follow the real tables (AC-H.6)', async () => {
    expect(await getSelfLearningStats(db)).toMatchObject({ citationsRecorded: 0, entriesScored: 0, promotionCandidates: 0, promoteRate: null });
    const a = await seedOldEntry(db);
    await addCitations(db, a, 2);
    await scoreEntry(db, a);
    await db.runAsync("INSERT INTO kb_promotion_queue (promotion_id, entry_id, source_tier, target_tier, reason, status) VALUES ('p1', ?, 'USER', 'PROJECT', 'r', 'APPROVED')", [a]);
    await db.runAsync("INSERT INTO kb_promotion_queue (promotion_id, entry_id, source_tier, target_tier, reason, status) VALUES ('p2', ?, 'USER', 'PROJECT', 'r', 'REJECTED')", [a]);
    expect(await getSelfLearningStats(db)).toMatchObject({
      citationsRecorded: 2, entriesScored: 1, promotionCandidates: 2, promotionsApproved: 1, promotionsRejected: 1, promoteRate: 0.5,
    });
  });
  it('stats without a promotion table counts zero candidates (no throw)', async () => {
    await db.execAsync('DROP TABLE kb_promotion_queue');
    expect((await getSelfLearningStats(db)).promotionCandidates).toBe(0);
  });
});
