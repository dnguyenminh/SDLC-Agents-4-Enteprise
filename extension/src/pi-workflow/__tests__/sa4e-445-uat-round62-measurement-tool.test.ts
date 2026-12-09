/**
 * SA4E-445 — VÒNG 6.2 (BỔ SUNG #2) — NGỮ NGHĨA ĐO của công cụ Tier-2.
 *
 * VÌ SAO CÓ SUITE NÀY: SM đo trên run live r9 ⇒ bảng 1:1 ra "MISSING" cho cả
 * 9 worker, nhưng phần lớn là BÁO ĐỘNG GIẢ:
 *   - `trips` lấy proxy `max(evidence, stops)` ⇒ một turn bị cắt KHÔNG có thinking
 *     (predicate HM1 loại ⇒ KHÔNG phải trip) vẫn bị đếm thành trip;
 *   - `tripsFromEvidence` đếm record `Batch Tool Activity Digest` (record ĐI KÈM của
 *     trip) ⇒ 1 trip bị đếm đôi;
 *   - FAIL-LOUD báo động cho worker KHÔNG có trip (không compaction ⇒ không có file
 *     là ĐÚNG, không phải lỗi).
 *
 * SUITE NÀY chạy CÔNG CỤ THẬT (child process) trên workspace fixture:
 *   MT-1 — worker CÓ artifact ⇒ `tripsSource='artifact'`, `trips` = giá trị artifact;
 *   MT-2 — worker KHÔNG có gì ⇒ `trips=0`, `artifacts='N/A (0 trip)'`;
 *   MT-3 — artifact trips=1 mà evidence/stops = 0 ⇒ artifact THẮNG proxy (MEAS-a);
 *   MT-4 — fixture sạch ⇒ exit 0, KHÔNG FAIL-LOUD;
 *   MT-5 — worker CÓ trip nhưng thiếu artifact ⇒ exit 1 + FAIL-LOUD (MEAS-b);
 *   MT-6 — bảng .md có đủ cột (tripsSource / eventsStarted / eventsEnded / artifacts);
 *   MT-7 — 1 trip headroom KHÔNG bị đếm đôi (record digest đi kèm không phải trip);
 *   MT-8 — cột `foldFailed` (SA4E-445 Vòng 6.2 — TA fix F9): OK / số / N/A và
 *           KHÔNG bao giờ FAIL-LOUD (một fold bị reject là chuyện bình thường).
 *   MT-9 — Vòng 6.2.1: counter `digestLlmSucceeded`/`digestFallbackCount` ĐƯỢC
 *           ĐỌC THẬT (bảng `llmOk/fallback` = `1/0`, totals = tổng thật);
 *   MT-10 — Vòng 6.2.1: artifact KHÔNG có counter (run TRƯỚC 6.2.1) ⇒ `null`
 *           + `MISSING` — TUYỆT ĐỐI KHÔNG phải 0 (0 là một con số có nghĩa).
 *
 * Fixture DÙNG CHUNG với `round62-measurement-selfcheck.mjs`
 * (`round62-measurement-fixture.mjs`) — KHÔNG nhân bản helper.
 *
 * MUTATION PROOF: `documents/SA4E-445/evidence/tier1/mutation-proof-preuat-vong62-measurement.mjs`
 * (MEAS-a ⇒ MT-3 đỏ · MEAS-b ⇒ MT-5 đỏ).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
// @ts-expect-error — the fixture is a plain .mjs module of the evidence folder.
import { buildFixture, runTool, tempRoot, WORKERS } from '../../../../documents/SA4E-445/evidence/tier1/round62-measurement-fixture.mjs';

let ROOT = '';
let clean: { code: number; stdout: string; stderr: string; report: any; md: string } = { code: -1, stdout: '', stderr: '', report: null, md: '' };
let dirty: { code: number; stdout: string; stderr: string; report: any; md: string } = { code: -1, stdout: '', stderr: '', report: null, md: '' };
let legacy: { code: number; stdout: string; stderr: string; report: any; md: string } = { code: -1, stdout: '', stderr: '', report: null, md: '' };

/** The row of ONE worker in the report. */
function rowOf(run: { report: any }, tabId: string) {
  return (run.report?.workers ?? []).find((w: any) => w.tabId === tabId);
}

/** The specs of the 3 fixtures (the clean one, the dirty one, the legacy one). */
function specs() {
  return {
    clean: {
      tag: 'fixture-clean',
      workers: [
        { tabId: WORKERS.A, sec: 10, evidence: true, metrics: true, event: true, digest: true },
        { tabId: WORKERS.B, sec: 20 },
        { tabId: WORKERS.D, sec: 30, metrics: true, foldFailed: 1 },
      ],
    },
    dirty: {
      tag: 'fixture-dirty',
      workers: [{ tabId: WORKERS.C, sec: 10, evidence: true }],
    },
    // SA4E-445 Vòng 6.2.1: the artifact of a run BEFORE 6.2.1 (no digest counter).
    legacy: {
      tag: 'fixture-legacy',
      workers: [{ tabId: WORKERS.A, sec: 10, evidence: true, metrics: true, omitDigestCounters: true }],
    },
  };
}

/** Build ONE fixture workspace + run the REAL tool on it. */
function runFixture(root: string, name: string, spec: unknown) {
  const fx = buildFixture(path.join(root, name), spec as any);
  return runTool(fx.manifest, path.join(root, `out-${name}`));
}

beforeAll(() => {
  ROOT = fs.mkdtempSync(path.join(tempRoot(), 'sa4e445-r62-meas-'));
  const s = specs();
  clean = runFixture(ROOT, 'clean', s.clean);
  dirty = runFixture(ROOT, 'dirty', s.dirty);
  legacy = runFixture(ROOT, 'legacy', s.legacy);
});

afterAll(() => {
  try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* best-effort */ }
});

describe('SA4E-445 Vòng 6.2 (bổ sung #2) — ngữ nghĩa đo của công cụ Tier-2', () => {
  it('(MT-1) worker CÓ artifact ⇒ trips lấy từ artifact (tripsSource=artifact)', () => {
    const row = rowOf(clean, WORKERS.A);
    expect(row).toBeTruthy();
    expect(row.tripsSource).toBe('artifact');
    expect(row.trips).toBe(1);
    expect(row.artifactStatus).toBe('OK');
    expect(row.metrics.compactionFoldPasses).toBe(1);
  });

  it('(MT-2) worker KHÔNG có gì ⇒ trips=0 + artifacts=N/A (0 trip) (KHÔNG phải lỗi)', () => {
    const row = rowOf(clean, WORKERS.B);
    expect(row.trips).toBe(0);
    expect(row.artifactStatus).toBe('N/A (0 trip)');
    expect(row.metricsPresent).toBe(false);
    expect(clean.report.totals.workersNoTripsNoMetrics).toContain(row.tab8);
  });

  it('(MT-3) artifact trips=1 mà evidence/stops=0 ⇒ artifact THẮNG proxy (MEAS-a)', () => {
    const row = rowOf(clean, WORKERS.D);
    expect(row.tripsFromEvidence).toBe(0);
    expect(row.tripsFromStops).toBe(0);
    expect(row.trips).toBe(1);
    expect(row.tripsSource).toBe('artifact');
  });

  it('(MT-4) fixture sạch ⇒ exit 0 + KHÔNG FAIL-LOUD', () => {
    expect(clean.code).toBe(0);
    expect(clean.report.totals.workersWithTripsMissingMetrics).toEqual([]);
    expect(clean.stderr).not.toContain('FAIL-LOUD');
  });

  it('(MT-5) worker CÓ trip nhưng thiếu artifact ⇒ exit 1 + FAIL-LOUD (MEAS-b)', () => {
    expect(dirty.code).toBe(1);
    expect(dirty.report.totals.workersWithTripsMissingMetrics).toEqual([WORKERS.C.slice(0, 8)]);
    expect(dirty.stderr).toContain('worker CÓ trip nhưng KHÔNG CÓ compaction-metrics.json');
    expect(dirty.stderr).toContain('KHÔNG được giả định là 0');
  });

  it('(MT-6) bảng .md có đủ cột (tripsSource / eventsStarted / eventsEnded / artifacts)', () => {
    for (const head of ['tripsSource', 'eventsStarted', 'eventsEnded', 'artifacts', 'trips(evidence)', 'trips(stops)']) {
      expect(clean.md).toContain(head);
    }
    expect(clean.md).toContain('N/A (0 trip ⇒ không compaction — ĐÚNG, không phải lỗi)');
    expect(clean.md).toContain('KHÔNG CÓ artifact');
  });

  it('(MT-7) 1 trip headroom KHÔNG bị đếm đôi (record digest đi kèm không phải trip)', () => {
    const row = rowOf(clean, WORKERS.A);
    expect(row.tripsFromEvidence).toBe(1);
    const dirtyRow = rowOf(dirty, WORKERS.C);
    expect(dirtyRow.tripsFromEvidence).toBe(1);
    expect(dirtyRow.trips).toBe(1);
  });

  it('(MT-8) cột foldFailed: OK / số / N/A — và KHÔNG bao giờ FAIL-LOUD', () => {
    expect(rowOf(clean, WORKERS.A).metrics.compactionFoldFailed).toBe(0);
    expect(rowOf(clean, WORKERS.D).metrics.compactionFoldFailed).toBe(1);
    expect(clean.md).toContain('foldFailed');
    const foldSection = clean.md.split('## 3.')[1] ?? '';
    const rowA = foldSection.split('\n').find((l) => l.startsWith(`|${rowOf(clean, WORKERS.A).tab8}|`)) ?? '';
    const rowB = foldSection.split('\n').find((l) => l.startsWith(`|${rowOf(clean, WORKERS.B).tab8}|`)) ?? '';
    const rowD = foldSection.split('\n').find((l) => l.startsWith(`|${rowOf(clean, WORKERS.D).tab8}|`)) ?? '';
    expect(rowA).toContain('|OK|');
    expect(rowB).toContain('|N/A|');
    expect(rowD).toContain('|1|');
    // A rejected fold is NOT an error ⇒ the clean fixture still exits 0.
    expect(clean.code).toBe(0);
    expect(clean.stderr).not.toContain('FAIL-LOUD');
  });

  it('(MT-9) counter digest ĐƯỢC ĐỌC THẬT (llmOk/fallback + totals + tỉ lệ)', () => {
    const row = rowOf(clean, WORKERS.A);
    expect(row.metrics.digestLlmSucceeded).toBe(1);
    expect(row.metrics.digestFallbackCount).toBe(0);
    expect(clean.report.totals.digestLlmSucceeded).toBe(2);
    expect(clean.report.totals.digestFallbackCount).toBe(0);
    expect(clean.report.totals.digestLlmSucceededOverTrips).toBe(1);
    expect(clean.report.totals.digestCountersComplete).toBe(true);
    const foldSection = clean.md.split('## 3.')[1] ?? '';
    const rowA = foldSection.split('\n').find((l) => l.startsWith(`|${row.tab8}|`)) ?? '';
    expect(rowA).toContain('|1/0|');
    expect(clean.md).toContain('llmOk=2');
    expect(clean.md).toContain('TỈ LỆ digest do LLM viết: 1.00');
  });

  it('(MT-10) artifact KHÔNG có counter ⇒ null + MISSING — TUYỆT ĐỐI KHÔNG phải 0', () => {
    const row = rowOf(legacy, WORKERS.A);
    expect(row.metrics.digestLlmSucceeded).toBeNull();
    expect(row.metrics.digestFallbackCount).toBeNull();
    expect(legacy.report.totals.digestLlmSucceeded).toBeNull();
    expect(legacy.report.totals.digestFallbackCount).toBeNull();
    expect(legacy.report.totals.digestLlmSucceededOverTrips).toBeNull();
    expect(legacy.report.totals.digestCountersMissingWorkers).toContain(row.tab8.slice(0, 8));
    const foldSection = legacy.md.split('## 3.')[1] ?? '';
    const rowA = foldSection.split('\n').find((l) => l.startsWith(`|${row.tab8}|`)) ?? '';
    expect(rowA).toContain('|MISSING/MISSING|');
    expect(legacy.md).toContain('llmOk=MISSING');
    // The run is legit (the code BEFORE 6.2.1) ⇒ a warning, NOT an error.
    expect(legacy.code).toBe(0);
    expect(legacy.stderr).toContain('WARN');
    expect(legacy.stderr).toContain('KHÔNG giả định 0');
    expect(legacy.stderr).not.toContain('FAIL-LOUD');
  });
});
