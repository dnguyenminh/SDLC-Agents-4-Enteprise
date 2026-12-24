/**
 * SA4E-474 admin routes (real admin app + real admin DB, same harness as admin.promotions.test):
 * GET stats (AC-H.6), GET queue + POST review (AC-H.3/H.4: approve USER->PROJECT, reject + cooldown),
 * validation (400), unknown candidate (404) and auth (401).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { Hono } from 'hono';
import pino from 'pino';
import { setupAdmin } from './admin.helpers.js';
import { getDbAdapter } from '../../../admin/admin-db.js';
import { ensurePromotionQueueTable } from '../../../modules/memory/promotion/scan-queue.js';

let app: Hono;
let headers: () => Record<string, string>;
const db = () => getDbAdapter();
const post = (entryId: number, body: unknown) => app.request(`/api/admin/kb/self-learning/queue/${entryId}/review`, {
  method: 'POST', headers: headers(), body: JSON.stringify(body),
});

/** Insert a USER entry + a PENDING queue row (tables of the unified admin DB). */
async function seedPending(tag: string): Promise<number> {
  await ensurePromotionQueueTable(db());
  const r = await db().runAsync(
    "INSERT INTO knowledge_entries (content, summary, type, scope, project_id) VALUES (?, ?, 'CONTEXT', 'USER', 'p-sl') ",
    [`content ${tag}`, `summary ${tag}`]);
  const id = Number(r.lastInsertRowid);
  await db().runAsync(
    "INSERT INTO kb_promotion_queue (promotion_id, entry_id, source_tier, target_tier, reason, score, status) VALUES (?, ?, 'USER', 'PROJECT', 'citations=2', 50, 'PENDING')",
    [`promo-sl-${tag}-${id}`, id]);
  return id;
}

beforeAll(async () => { const c = await setupAdmin(); app = c.app; headers = c.authHeaders; pino({ level: 'silent' }); });

describe('self-learning admin routes', () => {
  it('stats returns the four counters, requires auth', async () => {
    expect((await app.request('/api/admin/kb/self-learning/stats')).status).toBe(401);
    const res = await app.request('/api/admin/kb/self-learning/stats', { headers: headers() });
    expect(res.status).toBe(200);
    const { stats } = await res.json() as any;
    for (const k of ['citationsRecorded', 'entriesScored', 'promotionCandidates', 'promoteRate']) expect(stats).toHaveProperty(k);
  });
  it('queue lists the PENDING candidate; approve sets APPROVED and scope PROJECT', async () => {
    const id = await seedPending('approve');
    const list = await (await app.request('/api/admin/kb/self-learning/queue', { headers: headers() })).json() as any;
    expect(list.candidates.map((c: any) => c.entry_id)).toContain(id);
    const res = await post(id, { action: 'approve', comment: 'good entry' });
    expect(res.status).toBe(200);
    const row = await db().getAsync<any>('SELECT status FROM kb_promotion_queue WHERE entry_id = ?', [id]);
    const ke = await db().getAsync<any>('SELECT scope FROM knowledge_entries WHERE id = ?', [id]);
    expect([row.status, ke.scope]).toEqual(['APPROVED', 'PROJECT']);
  });
  it('reject sets REJECTED with a cooldown_until in the future', async () => {
    const id = await seedPending('reject');
    expect((await post(id, { action: 'reject', comment: 'not yet', cooldownDays: 14 })).status).toBe(200);
    const row = await db().getAsync<any>('SELECT status, cooldown_until FROM kb_promotion_queue WHERE entry_id = ?', [id]);
    expect(row.status).toBe('REJECTED');
    expect(Date.parse(row.cooldown_until)).toBeGreaterThan(Date.now() + 13 * 86_400_000);
  });
  it('invalid body is 400, unknown candidate is 404', async () => {
    const id = await seedPending('bad');
    expect((await post(id, { action: 'maybe', comment: 'x' })).status).toBe(400);
    expect((await post(id, { action: 'reject', comment: 'x', cooldownDays: 999 })).status).toBe(400);
    expect((await post(987654, { action: 'approve', comment: 'x' })).status).toBe(404);
  });
});
