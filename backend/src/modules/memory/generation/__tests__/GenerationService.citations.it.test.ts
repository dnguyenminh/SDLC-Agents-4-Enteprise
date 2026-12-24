/**
 * SA4E-462 IT — GenerationService with a scripted fake LLM: grounded answer,
 * citation validation, rows in the `citations` + `generation_citations`
 * tables, the refusal path and fail-closed project isolation.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { GenerationService } from '../GenerationService.js';
import { GenerationError } from '../types.js';
import { PROJECT, fakeLlm, makeGenerationDb, seedEntry, segment } from './gen-fixtures.js';
const QUERY = 'What is the generation cache TTL?';
describe('GenerationService (fake LLM)', () => {
  let db: SqliteAdapter;
  let entryId: number;
  beforeEach(async () => {
    db = await makeGenerationDb();
    entryId = await seedEntry(db);
  });
  it('answers with a valid citation and persists it to both tables', async () => {
    const svc = new GenerationService({ db, llm: fakeLlm({ sufficient: true, entryId }) });
    const res = await svc.generate({
      query: QUERY, projectId: PROJECT, actor: 'u1', segments: [segment(entryId)],
    });
    expect(res.success).toBe(true);
    expect(res.citations).toHaveLength(1);
    expect(res.citations![0].entryId).toBe(entryId);
    expect(res.answer).toContain(`[${entryId}]`); // valid markers stay in the text
    const rows = await db.allAsync<{ entry_id: number; cited_by: string }>('SELECT entry_id, cited_by FROM citations');
    expect(rows).toHaveLength(1);
    expect(rows[0].cited_by).toBe(`answer:${res.answer_id}`);
    const audit = await db.allAsync<{ generation_id: string; project_id: string }>(
      'SELECT generation_id, project_id FROM generation_citations');
    expect(audit).toEqual([{ generation_id: res.answer_id, project_id: PROJECT }]);
  });
  it('strips a fabricated marker and writes no citation row', async () => {
    const llm = fakeLlm({ sufficient: true, entryId: 99999 });
    const svc = new GenerationService({ db, llm });
    const res = await svc.generate({
      query: QUERY, projectId: PROJECT, actor: 'u1', segments: [segment(entryId)],
    });
    expect(res.citations).toHaveLength(0);
    expect(res.warnings?.join(' ')).toContain('not_in_context');
    expect(await db.allAsync('SELECT 1 FROM citations')).toHaveLength(0);
  });
  it('refuses (no answer, no citations) when the sufficiency gate says no', async () => {
    const svc = new GenerationService({
      db, llm: fakeLlm({ sufficient: false, entryId }), config: { loopMaxRounds: 1 },
    });
    const res = await svc.generate({
      query: QUERY, projectId: PROJECT, actor: 'u1', segments: [segment(entryId)],
      options: { loopRounds: 1 },
    });
    expect(res.success).toBe(false);
    expect(res.refusal).toBe(true);
    expect(res.citations ?? []).toHaveLength(0);
    expect(res.refusal_detail?.code).toBe('NOT_ENOUGH_CONTEXT');
    expect(await db.allAsync('SELECT 1 FROM citations')).toHaveLength(0);
  });
  it('fails closed without a project context', async () => {
    const svc = new GenerationService({ db, llm: fakeLlm({ sufficient: true, entryId }) });
    await expect(svc.generate({ query: QUERY, projectId: '', actor: 'u1' }))
      .rejects.toBeInstanceOf(GenerationError);
  });
});
