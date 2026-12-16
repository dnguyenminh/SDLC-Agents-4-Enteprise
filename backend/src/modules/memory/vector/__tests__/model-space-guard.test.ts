/**
 * The model-space guard of every embedding write path — SA4E-467 unit tests.
 *
 * B2 (RE-A-2). The guard is the last line of defence before a write that
 * would create a SECOND vector space: the distances of a mixed space are
 * meaningless (AC-A.7).
 */
import { describe, it, expect } from 'vitest';
import {
  checkModelSpace,
  MODEL_MISMATCH_CODE,
  readCorpusModels,
  guardModelSpace,
} from '../model-space-guard.js';

const ACTIVE = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

describe('SA4E-467 B2 the model-space guard', () => {
  it('passes on an empty corpus (nothing contradicts the write)', () => {
    const guard = checkModelSpace({ corpusModels: [], activeModel: ACTIVE });
    expect(guard.ok).toBe(true);
    expect(guard.code).toBeNull();
  });

  it('passes when the corpus holds exactly the active model', () => {
    const guard = checkModelSpace({ corpusModels: [ACTIVE], activeModel: ACTIVE });
    expect(guard.ok).toBe(true);
  });

  it('refuses a DIFFERENT corpus model (the mismatch branch)', () => {
    const guard = checkModelSpace({ corpusModels: ['other/model'], activeModel: ACTIVE });
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(MODEL_MISMATCH_CODE);
    expect(guard.reason).toContain(ACTIVE);
    expect(guard.reason).toContain('other/model');
    expect(guard.corpusModels).toEqual(['other/model']);
  });

  it('refuses a MIXED corpus (several spaces)', () => {
    const guard = checkModelSpace({ corpusModels: ['other/model', ACTIVE], activeModel: ACTIVE });
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(MODEL_MISMATCH_CODE);
    expect(guard.corpusModels).toEqual([ACTIVE, 'other/model']);
  });
});

describe('SA4E-467 B2 the corpus reader', () => {
  it('reads ONLY the models of the searchable rows (the quarantined rows hold no space)', async () => {
    const seen: string[] = [];
    const reader = {
      allAsync: async <T>(sql: string): Promise<T[]> => {
        seen.push(sql);
        return [{ model: ACTIVE }] as unknown as T[];
      },
    };
    const models = await readCorpusModels(reader);
    expect(models).toEqual([ACTIVE]);
    expect(seen[0]).toContain('embedding IS NOT NULL');
    expect(seen[0]).toContain('needs_reindex = FALSE');
  });

  it('measures + decides in one call', async () => {
    const reader = {
      allAsync: async <T>(): Promise<T[]> => [{ model: 'other/model' }] as unknown as T[],
    };
    const guard = await guardModelSpace(reader, ACTIVE);
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe(MODEL_MISMATCH_CODE);
  });
});
