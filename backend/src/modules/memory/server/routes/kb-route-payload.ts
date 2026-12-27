/**
 * The payload helpers of the H6 KB routes (SA4E-460).
 *
 * They keep the route modules thin: the FSD-shaped payloads and the request
 * parsing live here, the routes only orchestrate.
 */
import type { Context } from 'hono';
import type { QuarantineState } from '../../security/QuarantineService.js';
import type { KbChunkEnv } from './kb-route-scope.js';

/** The review body (FSD §3.6.8). */
export interface ReviewBody {
  resolution?: unknown;
  actor?: unknown;
  quarantine_id?: unknown;
  note?: unknown;
}

/** The FSD-shaped quarantine row (the masked reason detail is never exposed). */
export function mapQuarantineRow(row: Record<string, unknown>): Record<string, unknown> {
  return {
    quarantine_id: Number(row.id ?? row.quarantine_id ?? 0),
    entry_id: row.entry_id ?? null,
    project_id: row.project_id ?? null,
    state: row.state ?? null,
    reason_code: row.reason_code ?? null,
    trust_tier: row.trust_tier ?? null,
    actor: row.actor ?? null,
    actor_source: row.actor_source ?? null,
    created_at: row.created_at ?? null,
    reviewed_by: row.reviewed_by ?? null,
    reviewed_at: row.reviewed_at ?? null,
    resolution: row.resolution ?? null,
  };
}

/** The resolution of the body — only `promoted` and `dismissed` are valid. */
export function readResolution(value: unknown): 'promoted' | 'dismissed' | null {
  if (value === 'promoted' || value === 'dismissed') return value;
  return null;
}

/** The state filter of the list — `false` means the value is invalid. */
export function readState(raw: string | undefined): QuarantineState | false | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (raw === 'quarantined' || raw === 'blocked') return raw;
  return false;
}

/** The requested quarantine identity — the path wins over the body. */
export function resolveQuarantineId(pathId: string | undefined, body: ReviewBody): number | null {
  const raw = pathId ?? (typeof body.quarantine_id === 'number' ? String(body.quarantine_id) : undefined);
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.floor(parsed);
}

/** The request body — a malformed body is an empty body. */
export async function readJsonBody(c: Context<KbChunkEnv>): Promise<ReviewBody> {
  try {
    const body = await c.req.json();
    return (body ?? {}) as ReviewBody;
  } catch {
    return {};
  }
}
