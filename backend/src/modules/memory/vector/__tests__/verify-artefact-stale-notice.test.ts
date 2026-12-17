/**
 * F-6 — the withdrawn-V-6 verify artefact is marked STALE.
 *
 * SA4E-467 batch 5 (TA review of batch 4, finding F-6 — the only MAJOR of
 * the round). `documents/SA4E-467/evidence/kb-vector-verify.report.json` was
 * produced at commit 4100b860 (batch 3) under the WITHDRAWN V-6 criterion ⇒ it
 * carries NO `v6prime` block and its `criterion` string is the withdrawn one
 * ⇒ per TDD §4.8.3.1 (consequence 1) it is NOT evidence for V-6′.
 *
 * The fix adds ONE root-level marker (`staleNotice`) ⇒ the history of the
 * artefact stays byte-identical (no measured number is touched).
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..', '..', '..');
const ARTEFACT = path.join(REPO_ROOT, 'documents', 'SA4E-467', 'evidence', 'kb-vector-verify.report.json');

/**
 * The sha256 of the artefact AS COMMITTED at 4100b860 (the batch-3 content,
 * without the stale marker) — the "the old numbers did not change" proof.
 */
const LEGACY_SHA256 = 'cbdb9e2e9e564442653ae23f9324a475a14a62a86a46f428d7a8e9ce0ca622e2';

/** The artefact as it is on disk. */
function readArtefact() {
  return fs.readFileSync(ARTEFACT, 'utf8');
}

/** The legacy content of the artefact (the marker removed). */
function legacyContent(text: string) {
  const { staleNotice, ...legacy } = JSON.parse(text);
  void staleNotice;
  return JSON.stringify(legacy, null, 2) + '\n';
}

describe('SA4E-467 F-6 — the stale marker of the withdrawn-V-6 artefact', () => {
  it('the artefact is valid JSON', () => {
    const data = JSON.parse(readArtefact());
    expect(data).toBeTypeOf('object');
    expect(data.mode).toBe('plan');
  });

  it('the artefact carries the root-level `staleNotice` marker', () => {
    const data = JSON.parse(readArtefact());
    expect(data.staleNotice).toBeTypeOf('string');
    expect(data.staleNotice).toContain('STALE');
    expect(data.staleNotice).toContain('4100b860');
    expect(data.staleNotice).toContain("V-6'");
  });

  it('the marker names the consequence (NOT evidence for V-6′)', () => {
    const data = JSON.parse(readArtefact());
    expect(data.staleNotice).toContain('NOT evidence');
    expect(data.staleNotice).toContain('T+3-6');
  });

  it('the LEGACY numbers did not change (byte-identical to commit 4100b860)', () => {
    const legacy = legacyContent(readArtefact());
    expect(createHash('sha256').update(legacy).digest('hex')).toBe(LEGACY_SHA256);
  });

  it('the artefact really is the withdrawn-V-6 one (no `v6prime` block)', () => {
    const data = JSON.parse(readArtefact());
    expect(data.v6prime).toBeUndefined();
    expect(data.reembed.criterion).toContain('>= 0.95');
    expect(data.failed).toEqual(['V-6']);
  });
});
