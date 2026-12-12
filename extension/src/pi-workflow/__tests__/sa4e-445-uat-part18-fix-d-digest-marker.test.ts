/**
 * SA4E-445 Lane D (fix #2) — the digest marker must match the REAL header.
 *
 * ROOT CAUSE (verified on the real source): `turn-pruner.ts` matched
 * `\[TEMP-KB COMPACTED CONTEXT\]`, but the producer
 * (`session-host/temp-kb-validator.ts:42`) writes
 * `[TEMP-KB COMPACTED CONTEXT (N offloaded item(s) — …):]` — the `]` does NOT
 * follow `CONTEXT` ⇒ `digestProtected` was NEVER set ⇒ Stage-2 pruning deleted
 * the message digest ⇒ JJ28 failed at runtime.
 *
 * Every test below uses the REAL header shape (and the REAL `Compaction·`
 * block header) — the previous test used a FAKE header and passed green.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Message } from '@earendil-works/pi-ai';
import { pruneOldestTurnsToFit } from '../transcript-compaction/turn-pruner.js';
import { buildTempKbSynthesisContext } from '../session-host/temp-kb-validator.js';
import { clearTempKbStore, getOrCreateTempKbStore } from '../session-host/temp-kb-compaction-store.js';

/** The REAL Temp-KB digest header (temp-kb-validator.ts:42) — em dash U+2014. */
const REAL_HEADER =
  '[TEMP-KB COMPACTED CONTEXT (13 offloaded item(s) — cross-validate with your main context):]';

/** The REAL compaction block header (worker-context-compaction-block.ts:48) — middle dot U+00B7. */
const REAL_COMPACTION_HEADER =
  '----------------------Compaction· 170.8K in · 5.5K out----------------------';

const SESSION = 'sa4e-445-lane-d-digest';
let root = '';

const big = (n: number) => 'a'.repeat(n);
const sysMsg = (c: string): Message => ({ role: 'system', content: c, timestamp: 0 }) as Message;
const userMsg = (c: string): Message => ({ role: 'user', content: c, timestamp: 0 }) as Message;
const asstText = (c: string): Message => ({ role: 'assistant', content: [{ type: 'text', text: c }], timestamp: 0 }) as Message;
const textOf = (msgs: readonly Message[]): string => msgs.map((m) => JSON.stringify(m)).join('\n');

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-lane-d-'));
  clearTempKbStore(SESSION);
});
afterEach(() => {
  clearTempKbStore(SESSION);
  fs.rmSync(root, { recursive: true, force: true });
});

/** Offload `count` Temp-KB entries so the producer emits the REAL header. */
function seedRealDigest(count: number): void {
  const store = getOrCreateTempKbStore(SESSION, root);
  for (let i = 0; i < count; i++) {
    store.offload({
      sessionId: SESSION, workspaceRoot: root, sourceKey: `digest-${i}`, kind: 'thinking',
      turnIndex: i, rawContent: `raw ${i}`, digest: `fact ${i}`,
      fileLineRefs: [`src/a.ts:${i + 1}`], verifiedFacts: [`fact ${i}`], deadEnds: [],
    });
  }
}

/** The JJ28 scenario — the digest sits in its OWN turn (a user message). */
function scenarioWithDigest(digestText: string): Message[] {
  return [
    sysMsg('system prompt'),
    userMsg(big(20000)),
    asstText(big(20000)),
    userMsg(digestText),
    userMsg(big(20000)),
    asstText(big(20000)),
    userMsg('latest question'),
    asstText(big(30000)),
  ];
}

/** The same scenario WITHOUT any digest — the prune mechanism must still work. */
function scenarioWithoutDigest(): Message[] {
  return [
    sysMsg('system prompt'),
    userMsg(big(20000)),
    asstText(big(20000)),
    userMsg('DROPPABLE-MARKER ' + big(20000)),
    asstText(big(20000)),
    userMsg('latest question'),
    asstText(big(30000)),
  ];
}

/** The ANCHOR (first user message) carries the digest — its compaction must keep it. */
function scenarioAnchorCarriesDigest(): Message[] {
  const filler = Array.from({ length: 40 }, (_, i) => `filler ${i} ${'x'.repeat(200)}`);
  return [
    sysMsg('system prompt'),
    userMsg([...filler, REAL_HEADER].join('\n')),
    asstText(big(20000)),
    userMsg('latest question'),
    asstText('latest answer'),
  ];
}

describe('SA4E-445 Lane D — the digest marker matches the REAL header', () => {
  it('keeps the REAL Temp-KB digest message (budget 500)', () => {
    const res = pruneOldestTurnsToFit(scenarioWithDigest(REAL_HEADER), 500);
    expect(textOf(res.messages)).toContain('[TEMP-KB COMPACTED CONTEXT (13 offloaded item(s)');
  });

  it('keeps the REAL digest for budget 2000 and 1200', () => {
    for (const budget of [2000, 1200]) {
      const res = pruneOldestTurnsToFit(scenarioWithDigest(REAL_HEADER), budget);
      expect(textOf(res.messages)).toContain('[TEMP-KB COMPACTED CONTEXT (13 offloaded item(s)');
    }
  });

  it('still prunes the NON-digest turns (the prune mechanism is intact)', () => {
    const res = pruneOldestTurnsToFit(scenarioWithoutDigest(), 500);
    expect(res.prunedCount).toBeGreaterThan(0);
    expect(textOf(res.messages)).not.toContain('DROPPABLE-MARKER');
  });

  it('keeps a message that carries the Compaction· block header', () => {
    const res = pruneOldestTurnsToFit(scenarioWithDigest(REAL_COMPACTION_HEADER), 500);
    expect(textOf(res.messages)).toContain('Compaction·');
  });

  it('still matches the LEGACY [TEMP-KB COMPACTED CONTEXT] shape', () => {
    const legacy = '[TEMP-KB COMPACTED CONTEXT] verified fact here';
    const res = pruneOldestTurnsToFit(scenarioWithDigest(legacy), 500);
    expect(textOf(res.messages)).toContain('[TEMP-KB COMPACTED CONTEXT]');
  });

  it('keeps the digest when the ANCHOR carries it (the compaction must not drop it)', () => {
    const res = pruneOldestTurnsToFit(scenarioAnchorCarriesDigest(), 500);
    expect(textOf(res.messages)).toContain('[TEMP-KB COMPACTED CONTEXT (13 offloaded item(s)');
  });
});

describe('SA4E-445 Lane D — the header comes from the REAL producer', () => {
  it('the literal header is byte-identical to the producer output', () => {
    seedRealDigest(13);
    expect(buildTempKbSynthesisContext(SESSION, root).split('\n')[0]).toBe(REAL_HEADER);
  });

  it('the producer header survives the Stage-2 pruning', () => {
    seedRealDigest(13);
    const produced = buildTempKbSynthesisContext(SESSION, root);
    const res = pruneOldestTurnsToFit(scenarioWithDigest(produced), 500);
    expect(textOf(res.messages)).toContain('[TEMP-KB COMPACTED CONTEXT (13 offloaded item(s)');
  });
});
