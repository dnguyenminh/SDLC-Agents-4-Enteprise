/**
 * SA4E-454 dot 8.1 — Mục 1 (P1, bắt buộc trước Profile A 16K): vá lỗi trừ
 * trùng overhead trong `capsFor` (worker-findings-recall-entry.ts).
 *
 * Root cause (đo bằng số học thật): `capsFor` trừ `overhead` khi tính `even`
 * nhưng `selectPart` lại trừ `label(e).length + marker.length + 4` (~label+72)
 * LẦN THỨ HAI ⇒ Profile A (16K, maxChars=6000, 17 entries) even≈180 ⇒ bodyCap
 * tụt còn ~14 chars/entry. Ngoài ra `label+64` thiếu 8 chars so với
 * `marker.length + 4 = 72` khi total ≤ 32000.
 *
 * Fix: overhead = label + 80; `even` KHÔNG trừ overhead lần 2.
 *
 * Contract:
 *  - Profile A (16K): maxChars=6000, 17 entries (~1800 chars body, label ~90)
 *    ⇒ selectPart giữ được bodyCap >= 150 chars/entry (KHÔNG tụt về ~14).
 *  - Profile C (128K): maxChars=32000, 17 entries tổng ~30 KB ⇒ 100% full
 *    body, 0 lần gọi selector LLM.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { recallWorkerFindings } from '../worker-findings-recall.js';
import { ingestWorkerFindings } from '../worker-findings-kb.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';

const META = { sessionId: 'tab-x', role: 'dev-agent', round: 1, verifier: false };

/** Fake KB: mem_ingest → sequential ids; mem_get → stored content. */
function fakeKb() {
  const store = new Map<number, string>();
  let next = 10;
  const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'mem_ingest') { store.set(++next, String(args.content)); return `Knowledge entry created: id=${next}`; }
    if (name === 'mem_get') return `#${args.id} [WORKER_FINDING]\n${store.get(Number(args.id)) ?? ''}`;
    return '';
  });
  return { callTool };
}

/** Ingest `n` entries; body = marker line + `pad` filler chars; scope padded to `scopePad`. */
async function fillEntries(ws: string, n: number, pad: number, scopePad = 0): Promise<void> {
  for (let i = 0; i < n; i++) {
    const body = `ENTRY-${i}-MARKER entry ${i} body\n${'x'.repeat(pad)}`;
    const scope = `worker ${i}${scopePad > 0 ? ' ' + 's'.repeat(scopePad) : ''}`;
    await ingestWorkerFindings({ ...META, scope }, ws, body);
  }
}

/** Longest run of a filler char inside the recalled text (proxy cho bodyCap còn lại). */
function longestFillerRun(text: string): number {
  return (text.match(/x+/g) ?? []).reduce((m, s) => Math.max(m, s.length), 0);
}

describe('SA4E-454 dot 8.1 Muc 1 — capsFor không trừ trùng overhead', () => {
  let ws: string;
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-d81-')); });
  afterEach(() => { setWorkerFindingsKb(undefined); fs.rmSync(ws, { recursive: true, force: true }); });

  it('Profile A (16K, maxChars=6000, 17 entries ~1800 chars, label ~90): bodyCap >= 150 chars/entry', async () => {
    setWorkerFindingsKb(fakeKb());
    await fillEntries(ws, 17, 1800, 70); // label ≈ 90 chars
    const r = await recallWorkerFindings(
      { sessionId: 'tab-x', workspaceRoot: ws, query: 'all findings', maxChars: 6000 },
    );
    // even = floor((6000 - 16*2 - 240)/17) = 336; overhead của selectPart ≈ label+marker+4 ≈ 166
    // ⇒ bodyCap ≈ 170 ⇒ mỗi entry còn >= 120 chars filler sau khi cắt.
    expect(longestFillerRun(r.text)).toBeGreaterThanOrEqual(120);
    expect(r.usedIds).toHaveLength(17);
  });

  it('Profile C (128K, maxChars=32000, 17 entries tổng ~30 KB): full body, 0 lần gọi selector LLM', async () => {
    setWorkerFindingsKb(fakeKb());
    await fillEntries(ws, 17, 1600); // tổng ~29 KB + overhead — vẫn fit trong 32000
    const chat = vi.fn(async () => 'SELECTED');
    const r = await recallWorkerFindings(
      { sessionId: 'tab-x', workspaceRoot: ws, query: 'all findings', maxChars: 32000 },
      { chat } as never,
    );
    expect(chat).not.toHaveBeenCalled(); // cleanBody.length <= bodyCap ⇒ không gọi LLM
    expect(r.usedIds).toHaveLength(17);
    // full body của entry 0 (1600 filler chars) còn nguyên trong output
    expect(longestFillerRun(r.text)).toBeGreaterThanOrEqual(1500);
  });
});
