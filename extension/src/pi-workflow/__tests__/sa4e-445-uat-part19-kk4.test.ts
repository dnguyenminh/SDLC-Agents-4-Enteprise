/** SA4E-445 PHẦN 19 — KK4: the index row must NEVER contradict the stored report.
 *
 * UAT `da53d44b`:
 *   - 4/4 clean `FINDINGS: 0` tabs: the stored `.md` said
 *     `[SYSTEM-CHECK NO-FINDINGS — worker reported 0 defects]` while
 *     `worker-findings-index.json` said `verified: false` +
 *     `[SYSTEM-CHECK UNVERIFIED — findings not validated against workspace]`.
 *   - 4/4 dead synthesis tabs (`[INCOMPLETE SYNTHESIS …]`): the index said
 *     `verified: true` although the report contains NO finding — and Round 2
 *     spawned a VERIFIER with the brief
 *     `VERIFY these findings: [INCOMPLETE SYNTHESIS …]` (210.9 s burnt).
 *
 * Root cause (blueprint L5689-L5708):
 *   1. `worker-findings-kb-index-entry.ts` hard-coded the UNVERIFIED marker
 *      instead of `formatCheck(verify)` (no `noFindings` branch).
 *   2. `finding-verify-run.ts` did not recognise `[INCOMPLETE SYNTHESIS` as an
 *      unstructured fallback ⇒ the file names it lists passed the disk check.
 *   3. `delegation-next-spec.ts` did not exclude the incomplete synthesis from
 *      `isVerifiableReply` ⇒ the reply fell through to `handleFindings`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatCheck, verifyFinding } from '../peer/finding-verify.js';
import { ingestWorkerFindings } from '../peer/worker-findings-kb-ingest.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { nextSpecFor } from '../peer/delegation-next-spec.js';
import type { WorkerFindingMeta } from '../session-host/worker-findings-types.js';
import type { WorkerSpec } from '../peer/delegation-types.js';
import type { ParallelWorkerResult } from '../peer/types.js';

const MODELS = 'extension/src/pi-workflow/peer/models';

/**
 * The report of the dead worker tab `10235dce-61ad-4ea4-ae46-da4278e755b4` —
 * the REAL excerpt (copied from the stored artifact
 * `sa-agent-extension-src-pi-workflow-peer-models-r1-10235dce.md`).
 *
 * The REAL ledger of that tab holds 9 verified reads ⇒ the report ends with
 * `(9 files)`; production lists AT MOST 6 of them
 * (`worker-work-loop-incomplete-summary.ts` → `ranges.slice(0, 6)`).
 */
const INCOMPLETE = [
  '[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]',
  `FILES READ (verified on disk): ${MODELS}/negotiator-deps.ts (lines 1-58/58), ` +
  `${MODELS}/structured-finding.ts (lines 1-54/54), ${MODELS}/role-guidance.ts (lines 1-24/24), ` +
  `${MODELS}/resolution.ts (lines 1-73/73), ${MODELS}/responsibility-profile.ts (lines 1-48/48), ` +
  `${MODELS}/admission.ts (lines 1-27/27) (9 files)`,
].join('\n');

const META: WorkerFindingMeta = {
  sessionId: 'tab-kk4', role: 'sa-agent', scope: `sa-agent → ${MODELS}`, round: 1, verifier: false, verifiedCount: 0,
};

const SPEC: WorkerSpec = {
  role: 'sa-agent', title: `sa-agent → ${MODELS}`, task: 'review the models', scope: MODELS, attempt: 1,
};

/** The fulfilled worker result of the dead synthesis. */
function resultOf(output: string): ParallelWorkerResult {
  return {
    workerId: 'child-1', role: 'sa-agent', title: SPEC.title, status: 'fulfilled',
    output, scope: MODELS, attempt: 1,
  };
}

/** Fake KB: `mem_ingest` keeps the content, `mem_get` reads it back. */
function fakeKb() {
  const store = new Map<number, string>();
  let next = 100;
  const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'mem_ingest') {
      store.set(++next, String(args.content));
      return `Knowledge entry created: id=${next}, type=WORKER_FINDING`;
    }
    if (name === 'mem_get') return `#${args.id} [WORKER_FINDING]\n${store.get(Number(args.id)) ?? ''}`;
    return '';
  });
  return { callTool, store };
}

/** The legacy marker that contradicted the stored report (must exist NOWHERE). */
const LEGACY_MARKER = 'findings not validated against workspace';

/** Every production `.ts` file of the peer layer (the `__tests__` dirs are skipped). */
function peerSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') out.push(...peerSourceFiles(abs));
      continue;
    }
    if (entry.name.endsWith('.ts')) out.push(abs);
  }
  return out;
}

/** The 9 files the dead worker really read (they exist on disk, real line counts). */
const READ_FILES = [
  { name: 'negotiator-deps.ts', lines: 58 },
  { name: 'structured-finding.ts', lines: 54 },
  { name: 'role-guidance.ts', lines: 24 },
  { name: 'resolution.ts', lines: 73 },
  { name: 'responsibility-profile.ts', lines: 48 },
  { name: 'admission.ts', lines: 27 },
  { name: 'delegation-request.ts', lines: 33 },
  { name: 'compaction-summary.ts', lines: 136 },
  { name: 'claim-check-envelope.ts', lines: 79 },
];

/** Write the read files on disk (the disk check must not drift from the ledger). */
function writeWorkspace(ws: string): void {
  for (const f of READ_FILES) {
    const abs = path.join(ws, MODELS, f.name);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const body = Array.from({ length: f.lines }, (_, i) => `export const item${i} = ${i};`).join('\n');
    fs.writeFileSync(abs, `${body}\n`, 'utf8');
  }
}

describe('SA4E-445 PHẦN 19 — KK4 (index verdict + no phantom Verifier)', () => {
  let ws = '';
  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-kk4-'));
    writeWorkspace(ws);
  });
  afterEach(() => {
    setWorkerFindingsKb(undefined);
    fs.rmSync(ws, { recursive: true, force: true });
  });

  it('KK4-AC1: a clean FINDINGS: 0 report says NO-FINDINGS in the index (never UNVERIFIED)', async () => {
    const kb = fakeKb();
    setWorkerFindingsKb(kb);
    const entry = await ingestWorkerFindings(META, ws, 'FINDINGS: 0\n- No defect found in the reviewed scope.', null);
    expect(entry!.systemCheck).toBe('[SYSTEM-CHECK NO-FINDINGS — worker reported 0 defects]');
    expect(entry!.systemCheck).not.toContain('UNVERIFIED');
    expect(entry!.error).toBeUndefined();
    expect(kb.store.get(entry!.kbId!)).toContain('[SYSTEM-CHECK NO-FINDINGS — worker reported 0 defects]');
  });

  it('KK4-AC1b: the persisted index row carries the SAME marker as the stored report', async () => {
    const kb = fakeKb();
    setWorkerFindingsKb(kb);
    await ingestWorkerFindings(META, ws, 'FINDINGS: 0\n- Nothing to report.', null);
    const row = readWorkerFindingsIndex(META.sessionId, ws)[0]!;
    expect(row.systemCheck).toBe(formatCheck(verifyFinding('FINDINGS: 0\n- Nothing to report.', ws)));
    expect(row.systemCheck).not.toContain('UNVERIFIED');
  });

  it('KK4-AC2: an INCOMPLETE SYNTHESIS report is never `verified` (the GAP survives)', async () => {
    const kb = fakeKb();
    setWorkerFindingsKb(kb);
    expect(verifyFinding(INCOMPLETE, ws).verified).toBe(false);
    const entry = await ingestWorkerFindings(META, ws, INCOMPLETE, null);
    expect(entry!.verified).toBe(false);
    expect(entry!.error).toBe('GAP — synthesis truncated after reading 9 files');
    expect(INCOMPLETE).toContain('(9 files)');
  });

  it('KK4-AC3: Round 1 never spawns a VERIFIER for a dead synthesis', () => {
    const next = nextSpecFor(SPEC, resultOf(INCOMPLETE), 1, {});
    expect(next?.verifier).not.toBe(true);
    if (next) expect(next.title).toContain('(retry)');
  });

  it('KK4-AC4: the legacy UNVERIFIED marker exists in NO production source file', () => {
    const dir = path.join(process.cwd(), 'src', 'pi-workflow', 'peer');
    const hits = peerSourceFiles(dir)
      .filter((f) => fs.readFileSync(f, 'utf8').includes(LEGACY_MARKER))
      .map((f) => path.relative(process.cwd(), f));
    expect(hits).toEqual([]);
  });
});
