/**
 * SA4E-459 Wave B2 — every SA4E-472/474 setting is in the backend admin config screen: visible with
 * env var + meta, PATCHable (hot, no restart), zod-validated (type + bounds), read by the features
 * through getKbRag, and the served SPA renders them (flags as checkboxes, numbers as inputs).
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Hono } from 'hono';
import { setupAdmin } from './admin.helpers.js';
import { getKbRag, setKbRagForTest } from '../../../config/kb-rag/kb-rag-store.js';

let app: Hono;
let headers: () => Record<string, string>;
/** B2 keys: [key, valid value, invalid value, default]. */
const B2: Array<[string, unknown, unknown, unknown]> = [
  ['selfRagEnabled', true, 'maybe', false], ['selfRagRetrieveThreshold', 0.7, 1.5, 0.5],
  ['selfRagSegmentThreshold', 0.4, -0.1, 0.6], ['selfRagMaxRetryRounds', 3, 9, 2],
  ['selfRagRetryTokenBudget', 500, 50, 2000], ['selfRagGraderTimeoutMs', 1000, 10, 2000],
  ['selfLearningEnabled', true, 2, false], ['selfLearningCooldownDays', 14, 0, 30],
  ['selfLearningJunkQualityFloor', 40, 101, 20], ['selfLearningMinSummaryChars', 8, 0, 3],
];
const patch = (key: string, value: unknown) => app.request(`/api/admin/config/kbRag/${key}`, {
  method: 'PATCH', headers: headers(), body: JSON.stringify({ value }),
});
const getConfig = async () => (await (await app.request('/api/admin/config', { headers: headers() })).json()) as any;
beforeAll(async () => { const ctx = await setupAdmin(); app = ctx.app; headers = ctx.authHeaders; });
beforeEach(() => setKbRagForTest({}));
afterAll(() => setKbRagForTest(null));

describe('Admin config — kbRag B2 settings (472/474)', () => {
  it('GET lists every B2 key with default, env var and no restart flag', async () => {
    const body = await getConfig();
    for (const [key, , , def] of B2) {
      expect(body.config.kbRag[key]).toEqual(def);
      expect(body.config.kbRagMeta[key]).toMatchObject({ source: 'default', locked: false, requiresRestart: false });
      expect(body.config.kbRagMeta[key].envVar).toMatch(/^KB_(SELF_RAG|SELF_LEARNING)_/);
    }
  });
  it.each(B2)('PATCH %s = %j applies without restart; invalid %j is 400', async (key, good, bad) => {
    const ok = await patch(key, good);
    expect(ok.status).toBe(200);
    expect((await ok.json()).requiresRestart).toBe(false);
    expect((getKbRag() as unknown as Record<string, unknown>)[key]).toEqual(good);
    expect((await patch(key, bad)).status).toBe(400);
  });
  it('the admin SPA renders the B2 keys through the generic kbRag renderer', async () => {
    const html = await (await app.request('/admin', { headers: headers() })).text();
    expect(html).toContain("section==='kbRag'");
    expect(html).toContain('self-learning-counters');
  });
});
