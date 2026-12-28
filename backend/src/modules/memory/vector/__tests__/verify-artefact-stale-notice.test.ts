/**
 * F-6 — the verify artefact of SA4E-467 is STATE-AWARE (SA4E-467 batch 5).
 *
 * State A — the WITHDRAWN-V-6 artefact (commit 4100b860, the withdrawn
 * criterion): NO `v6prime` block ⇒ NOT evidence for V-6′ (TDD §4.8.3.1
 * consequence 1) ⇒ the batch added ONE root-level marker (`staleNotice`)
 * without touching a measured number (the legacy bytes stay byte-identical).
 * State B — the artefact REGENERATED at T+3-6 (`npm run kb:vector:verify`): a
 * real `v6prime` block (the drift-invariant criterion) and no stale marker ⇒
 * the F-9/F-10 tri-state contract applies to it.
 *
 * The test accepts EXACTLY ONE of the two states (A XOR B) and REJECTS every
 * other state ⇒ no red window at T+3-6 and no vacuous pass either.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..', '..', '..');
/** The artefact path (repo-relative — the git commands need it). */
const ARTEFACT_REL = 'documents/SA4E-467/evidence/kb-vector-verify.report.json';
const ARTEFACT = path.join(REPO_ROOT, ...ARTEFACT_REL.split('/'));

/** The sha256 of the artefact AS COMMITTED at 4100b860 (without the marker). */
const LEGACY_SHA256 = 'cbdb9e2e9e564442653ae23f9324a475a14a62a86a46f428d7a8e9ce0ca622e2';

/** The two legal states of the artefact. */
type ArtefactState = 'withdrawn-v6' | 'v6prime';

/**
 * Classify the artefact: EXACTLY ONE of the two legal states (A XOR B).
 * `null` = NEITHER state or BOTH (ambiguous) ⇒ REJECTED (never a vacuous pass).
 */
function classifyArtefactState(data: unknown): ArtefactState | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const stale = typeof record.staleNotice === 'string' && record.staleNotice.includes('STALE');
  const v6prime = record.v6prime !== null && typeof record.v6prime === 'object';
  if (stale === v6prime) return null;
  return stale ? 'withdrawn-v6' : 'v6prime';
}

/** The artefact as it is on disk. */
function readArtefact(): string {
  return fs.readFileSync(ARTEFACT, 'utf8');
}

/** The legacy content of the artefact (the marker removed). */
function legacyContent(text: string): string {
  const { staleNotice, ...legacy } = JSON.parse(text);
  void staleNotice;
  return JSON.stringify(legacy, null, 2) + '\n';
}

/** The commit that introduced the `staleNotice` marker (the pickaxe ⇒ self-maintaining). */
function markerCommit(): string {
  const args = ['log', '-S', 'staleNotice', '--format=%H', '--reverse', '--', ARTEFACT_REL];
  return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' }).trim().split(/\r?\n/)[0];
}

/** The withdrawn-V-6 artefact + its stale marker, as committed (immutable blob). */
function withdrawnBlob(): string {
  return execFileSync('git', ['show', `${markerCommit()}:${ARTEFACT_REL}`], { cwd: REPO_ROOT, encoding: 'utf8' });
}

/** The live artefact + its classified state. */
const liveText = readArtefact();
const liveData = JSON.parse(liveText);
const liveState = classifyArtefactState(liveData);

/**
 * The withdrawn-V-6 source: the LIVE file while it is state A, else the
 * immutable git blob of the commit that introduced the marker (the historical
 * evidence survives the regeneration at T+3-6).
 */
function withdrawnSource(): string {
  return liveState === 'withdrawn-v6' ? liveText : withdrawnBlob();
}

/** A synthetic V-6′ artefact (the shape the regenerated one will carry). */
function v6primeFixture(): Record<string, unknown> {
  return {
    mode: 'plan',
    checks: [
      { id: 'V-6-prime', passed: null }, { id: 'V-2', passed: true }, { id: 'V-3', passed: false },
    ],
    failed: ['V-3'],
    notMeasured: ['V-6-prime'],
    v6prime: {
      criterion: "V-6' (TDD §4.8.3.1) — the drift-invariant replacement of the withdrawn V-6.",
      passed: null,
    },
  };
}

/** The V-6′ source: the LIVE file when it is state B, else the synthetic fixture. */
function v6primeSource(): Record<string, any> {
  return liveState === 'v6prime' ? liveData : v6primeFixture();
}

describe('SA4E-467 F-6 — the artefact is in EXACTLY ONE legal state', () => {
  it('the artefact is valid JSON', () => {
    expect(liveData).toBeTypeOf('object');
    expect(liveData.mode).toBe('plan');
  });

  it('the live artefact is classified (A XOR B — never neither)', () => {
    expect(['withdrawn-v6', 'v6prime']).toContain(liveState);
  });

  it('an artefact in NEITHER state is REJECTED', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-467-artefact-'));
    const file = path.join(dir, 'kb-vector-verify.report.json');
    fs.writeFileSync(file, JSON.stringify({ mode: 'plan', checks: [] }), 'utf8');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.rmSync(dir, { recursive: true, force: true });
    expect(classifyArtefactState(data)).toBeNull();
  });

  it('an artefact with BOTH the marker and a `v6prime` block is REJECTED (ambiguous)', () => {
    expect(classifyArtefactState({ staleNotice: 'STALE', v6prime: { passed: true } })).toBeNull();
  });
});

describe.skipIf(Boolean(JSON.parse(withdrawnSource()).v6prime))('SA4E-467 F-6 — state A — the withdrawn-V-6 artefact (before T+3-6)', () => {
  it('the artefact carries the root-level `staleNotice` marker', () => {
    const data = JSON.parse(withdrawnSource());
    expect(data.staleNotice).toBeTypeOf('string');
    expect(data.staleNotice).toContain('STALE');
    expect(data.staleNotice).toContain('4100b860');
    expect(data.staleNotice).toContain("V-6'");
  });

  it('the marker names the consequence (NOT evidence for V-6′)', () => {
    const data = JSON.parse(withdrawnSource());
    expect(data.staleNotice).toContain('NOT evidence');
    expect(data.staleNotice).toContain('T+3-6');
  });

  it('the LEGACY numbers did not change (byte-identical to commit 4100b860)', () => {
    const legacy = legacyContent(withdrawnSource());
    expect(createHash('sha256').update(legacy).digest('hex')).toBe(LEGACY_SHA256);
  });

  it('the artefact really is the withdrawn-V-6 one (no `v6prime` block)', () => {
    const data = JSON.parse(withdrawnSource());
    expect(data.v6prime).toBeUndefined();
    expect(data.reembed.criterion).toContain('>= 0.95');
    expect(data.failed).toEqual(['V-6']);
  });
});

describe('SA4E-467 F-6 — state B — the regenerated V-6′ artefact (after T+3-6)', () => {
  it('the `v6prime` block is a non-null object', () => {
    const data = v6primeSource();
    expect(typeof data.v6prime).toBe('object');
    expect(data.v6prime).not.toBeNull();
  });

  it('the V-6′ criterion is named (the drift-invariant criterion)', () => {
    const data = v6primeSource();
    expect(typeof data.v6prime.criterion).toBe('string');
    expect(data.v6prime.criterion.length).toBeGreaterThan(0);
    expect(data.v6prime.criterion).toContain('V-6');
  });

  it('the V-6′ verdict and its checklist row are tri-state', () => {
    const data = v6primeSource();
    expect([true, false, null]).toContain(data.v6prime.passed);
    const row = data.checks.find((check: { id: string }) => check.id === 'V-6-prime');
    expect(row).toBeDefined();
    expect(['V-6-prime'].includes(row.id)).toBe(true);
    expect([true, false, null]).toContain(row.passed);
  });

  it('EVERY checklist row is tri-state (a "not measured" row is neither true nor false)', () => {
    const data = v6primeSource();
    expect(Array.isArray(data.checks)).toBe(true);
    for (const row of data.checks) expect([true, false, null]).toContain(row.passed);
  });

  it('the "not measured" rows are published in `notMeasured[]` (F-10)', () => {
    const data = v6primeSource();
    expect(Array.isArray(data.notMeasured)).toBe(true);
    const notMeasuredIds = data.checks.filter((c: { passed: unknown }) => c.passed === null).map((c: { id: string }) => c.id);
    for (const id of notMeasuredIds) expect(data.notMeasured).toContain(id);
  });

  it('`failed[]` holds ONLY the rows with `passed === false` (F-9/F-10)', () => {
    const data = v6primeSource();
    expect(Array.isArray(data.failed)).toBe(true);
    const expected = data.checks.filter((c: { passed: unknown }) => c.passed === false).map((c: { id: string }) => c.id);
    expect([...data.failed].sort()).toEqual([...expected].sort());
  });
});
