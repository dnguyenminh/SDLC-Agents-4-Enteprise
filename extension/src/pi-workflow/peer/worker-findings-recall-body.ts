/**
 * SA4E-445 live `9b9af7b5` (P0) — the BODY of one recalled entry.
 *
 * THE DEFECT: `loadBody` called `mem_get` for EVERY entry that has a `kbId`.
 * When the backend KB was down (`TypeError: fetch failed` at 13:54Z) the call
 * THREW ⇒ the recall failed for every entry ⇒ the coordinator got
 * `NO RELEVANT FINDINGS` + `recall failed`, burned all 12 recall turns and
 * panicked a helper worker — while 13 report `.md` files sat intact on disk
 * at `e.localPath` (the local copy exists exactly for this case).
 *
 * THE FIX (fail-open, never fail-loud on a transport error):
 *   1. the cache first (unchanged);
 *   2. `mem_get` in a try/catch — a THROW or an unusable body falls back to
 *      the local copy;
 *   3. the local copy is CACHED too ⇒ the failing KB is not called again for
 *      the same entry;
 *   4. only when BOTH the KB and the local copy fail is the entry a gap.
 */
import { debugError } from '../../debug-logger.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { readLocalBody } from '../session-host/fallback-coordinator-findings.js';
import { requireWorkerFindingsKb, type WorkerFindingsKbPort } from './worker-findings-kb-port.js';
import { bodyKey, getCachedBody, setCachedBody } from './recall-cache.js';
import { extractText } from '../../pi-agent/context-retrieval/search-provider.js';
import { z } from 'zod';
import type { RecallRequest } from './worker-findings-recall-types.js';

/** Zod schema for the unwrapped KB text (protocol boundary validation). */
const KbTextSchema = z.string().min(1);

/** Body of one entry: either the stored text or the gap explaining why not. */
export type BodyOutcome = { ok: true; body: string } | { ok: false; gap: string };

/** Unwrapped KB text of one entry — empty/garbled text is a SYSTEM gap. */
function parseKbBody(raw: string, e: WorkerFindingIndexEntry): BodyOutcome {
  const body = extractText(raw);
  const parsed = KbTextSchema.safeParse(body);
  if (!parsed.success || !parsed.data.trim()) {
    debugError(`[WorkerFindingsRecall] #${e.kbId} unwrapped to empty/invalid text — reporting as a system gap`);
    return { ok: false, gap: 'mem_get returned no usable text for this entry (system issue, NOT a missing finding).' };
  }
  return { ok: true, body: parsed.data };
}

/** The local copy as the body of one entry (cached — the KB is not called again). */
function localOutcome(kb: WorkerFindingsKbPort, key: string, e: WorkerFindingIndexEntry, reason: string): BodyOutcome {
  const body = readLocalBody(e);
  if (body === undefined || !body.trim()) {
    return { ok: false, gap: `${reason} AND the local copy is unreadable (kbId=${e.kbId}) — system issue, NOT a missing finding.` };
  }
  setCachedBody(kb, key, body);
  return { ok: true, body };
}

/** Body of one entry: cached first, else the KB, else the LOCAL COPY. */
export async function loadBody(
  kb: WorkerFindingsKbPort,
  e: WorkerFindingIndexEntry,
  req: RecallRequest,
): Promise<BodyOutcome> {
  const kbId = e.kbId!;
  const bKey = bodyKey(req.workspaceRoot, req.sessionId, kbId);
  const cached = getCachedBody(kb, bKey);
  if (cached !== undefined) return { ok: true, body: cached };
  try {
    const raw = await kb.callTool('mem_get', { id: kbId });
    const outcome = parseKbBody(raw, e);
    if (!outcome.ok) return localOutcome(kb, bKey, e, 'mem_get returned no usable text');
    setCachedBody(kb, bKey, outcome.body);
    return outcome;
  } catch (err) {
    debugError(`[WorkerFindingsRecall] mem_get #${kbId} failed — falling back to the local copy`,
      err instanceof Error ? err : new Error(String(err)));
    return localOutcome(kb, bKey, e, 'mem_get failed');
  }
}

/** The KB port of the session (the recall seam resolves it lazily). */
export function recallKb(): WorkerFindingsKbPort {
  return requireWorkerFindingsKb();
}
