# Requirements Traceability Matrix (RTM)

## SDLC-Agents-4-Enterprise — SA4E-467 / SA4E-468: KB Vector Store v2 + Backlog Drain — Wave 0'

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-467; SA4E-468 |
| Title | Wave 0' acceptance-criteria traceability matrix |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-18 |
| Status | Approved — BA business-coverage verdict **APPROVED** (2026-12-18, round 2/2); SM test-planning gate pending |
| Related STP | documents/SA4E-467/STP.md |
| Related STC | documents/SA4E-467/STC.md |
| Test verdict authority | documents/SA4E-467/TEST-REPORT.md — APPROVED (747c3222) |
| Canonical evidence | documents/SA4E-467/evidence/** (ac3b0db8; read-only) |

---

## 1. Purpose and signing rules

This independent RTM maps every Wave 0' acceptance-criteria row to its business requirement, FSD contract, executable test case, real test command/gate, admitted evidence file and measured result. It contains exactly **27 AC/scope rows**: 24 signed rows plus the three explicitly unsigned/deferred rows.

A row is signed only when:

1. the FSD/TDD marks the behaviour as shipped (not Designed or DEFERRED);
2. at least one STC case and one admitted evidence file exist;
3. the evidence is measured on the real UAT engine, real SQLite parity engine, an authentic executed test suite, or a read-only state probe;
4. a canonical artefact is cited with its commit and measurement time; and
5. the result does not overstate a mechanism-level proof as a business outcome.

---

## 2. Acceptance-Criteria Traceability Matrix — 27 rows

| AC | BRD (UC/BR) | FSD (§/UC/interface) | STC TC ID | Test suite / gate (real command) | Evidence file (relative path + commit) | Measured result | Sign state | Note / deviation |
|----|-------------|------------------------|-----------|-------------------------------|-------------------------------------|-----------------|------------|------------------|
| AC-A.1 | US-1; UC-01; BR-01, BR-02 | §3.1 UC-01; I-01…I-04, I-08…I-10 | TC-001, TC-002, TC-200, TC-201, TC-202, TC-203, TC-300, TC-403 (write-gated, unsigned), TC-604 (carried, unsigned) | KB_VECTOR_EVIDENCE_DIR=<TEMP> node scripts/kb-vector-store/check-suite-467.mjs | documents/SA4E-467/evidence/kb-vector-migrate-apply.report.json (ac3b0db8) | scanned=2591 = migrated 2010 + skipped 581 + mismatch 0; skip reason hash_backend_signature_not_comparable; full provenance on 2010 | ✅ SIGNED | B-15 unbounded limit remains open in TC-403; no write re-run. B-19 masking remains carried in TC-604 and is not signed. |
| AC-A.1b | US-1; UC-01; BR-03, BR-06 | §3.1 UC-01; §4.2; I-04, I-25 | TC-003, TC-004, TC-101 | node scripts/kb-vector-store/check-suite-467.mjs; npx vitest run src/modules/memory/vector | documents/SA4E-467/evidence/kb-vector-verify.report.json (ac3b0db8) | total=2835; with_embedding=2835; stale=0; hash_in_onnx=0; distinct_models=1; failed=[]; notMeasured=[] | ✅ SIGNED | One comparable space; 581 quarantined rows were re-embedded. |
| AC-A.1c | US-1; UC-01; BR-05 | §3.1 UC-01; I-01…I-03 | TC-100, TC-602 | npx vitest run src/modules/memory/vector/__tests__/verify-v6prime.test.ts; npx vitest run src/modules/memory/vector/__tests__/verify-drift-population-contract.test.ts | documents/SA4E-467/evidence/kb-vector-drift.json (ac3b0db8) | population=2010; drifted=839; driftedRate=0.4174; threshold=0.95; p05=0.362802; p50=0.994678; reporting-only | ✅ SIGNED | Live route capture is blocked by B-5; canonical artefact is fresh after C-1. |
| AC-A.2 | US-1; UC-01; BR-07 | §3.1 UC-01; I-11, I-13 | TC-005, TC-014, TC-104, TC-204, TC-205, TC-402 | node scripts/kb-vector-store/check-suite-467.mjs; npx vitest run src/modules/memory/vector/__tests__/drain-scope.test.ts | documents/SA4E-467/evidence/kb-vector-drain-plan.report.json (ac3b0db8) | candidates=244; UAT split=2010 legacy + 581 quarantined + 244 live_onnx; 468 excludes VECTOR_EMBEDDING | ✅ SIGNED | PLAN is cited; drain apply is not re-executed. |
| AC-A.3 | US-2; UC-02; BR-10 | §3.2 UC-02; I-25; TDD 467 §15.1a | TC-006, TC-600 | node scripts/kb-vector-store/check-suite-467.mjs; npx vitest run src/modules/memory/vector/__tests__/ann-plan-evidence.test.ts | documents/SA4E-467/evidence/kb-vector-real-shape-explain.report.json (ac3b0db8) | real shape hasJoin=true; usesIndex=true; usesSeqScan=false; idx_kv_embedding_hnsw on corpus 14835 | ✅ SIGNED | C-A.3-1…4 recorded; natural exact plan is observed, not judged. |
| AC-A.4 | US-2; UC-02; BR-11, BR-15 | §3.2 UC-02; I-25; §10.3 | TC-007, TC-600 | npx vitest run src/modules/memory/vector/__tests__/benchmark-protocol.test.ts; npx vitest run src/modules/memory/vector/__tests__/benchmark-plan.test.ts | documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json (ac3b0db8) | corpus=14835; ratio_net=9.98; CI lower=8.57; ratio_server=19.14; staleRows=0; provisional=false | ✅ SIGNED | Canonical write benchmark is cited and not re-run. |
| AC-A.5 | US-2; UC-02; BR-12 | §3.2 UC-02; §10.3 | TC-008, TC-601 | npx vitest run src/modules/memory/vector/__tests__/benchmark-recall.test.ts | documents/SA4E-467/evidence/kb-vector-benchmark-apply.report.json (ac3b0db8) | 200 exact queries; recall@10=0.988 at ef_search=80; min=0.8; p5=0.9 | ✅ SIGNED | ONNX-only measured corpus; exact arm uses Seq Scan. |
| AC-A.6 | US-2; UC-02; BR-13 | §3.2 UC-02; I-05, I-07 | TC-009, TC-103, TC-207 (carried, unsigned), TC-605 (carried, unsigned) | node scripts/kb-vector-store/check-suite-467.mjs; npx vitest run backend/tests/e2e/kb-vector-store.e2e.test.ts | documents/SA4E-467/evidence/kb-vector-suite-467.report.json (ac3b0db8) | SQLite mode=exact_scan_fallback; degraded counters visible; UAT mode=ann, degraded_total=0 | ✅ SIGNED | B-16 redaction and B-20 project predicate remain carried security conditions. |
| AC-A.7 | US-1; UC-01; BR-06, BR-08 | §3.1 UC-01; I-25; §9.1 | TC-004, TC-206, TC-400 | npx vitest run src/modules/memory/vector/__tests__/kb-vector-model-space-paths.it.test.ts; npx vitest run src/modules/memory/vector/__tests__/kb-vector-write-guards.it.test.ts | documents/SA4E-467/evidence/kb-vector-migrate-apply.report.json (ac3b0db8) | 581 quarantined with reason; mismatch=0; wrong model/dimension skipped with zero write | ✅ SIGNED | Mismatch counters published; no fatal query path. |
| AC-A.8 | US-1; UC-01; BR-09 | §3.1 UC-01; I-08, I-09 | TC-102, TC-301 | node scripts/kb-vector-store/check-suite-467.mjs | documents/SA4E-467/evidence/kb-vector-migrate-reapply-after-rollback.log + kb-vector-rollback-drill-d2a.json (ac3b0db8) | Re-apply repeats 2591/2010/581/0 with unchanged checksum; scoped drill preserves live_onnx | ✅ SIGNED | Historical write proof is cited; no migrate apply re-run. |
| AC-A.9 | US-2; UC-02; BR-14 | §3.2 UC-02; I-04, I-05; §5.2 | TC-010, TC-103 | node scripts/kb-vector-store/check-suite-467.mjs | documents/SA4E-467/evidence/kb-vector-suite-467.report.json (ac3b0db8) | Real SQLite + real Hono + real DDL; same envelope/provenance/top-k semantics; tie tolerance 1e-6 | ✅ SIGNED | Logical parity, not bit-identical ordering. |
| AC-A.10 | US-2; UC-02; BR-16, BR-17 | §3.2 UC-02; §5.1; I-16 | TC-302, TC-603 (carried, unsigned) | KB_VECTOR_EVIDENCE_DIR=<TEMP> node scripts/kb-vector-store/check-suite-467.mjs; npx vitest run src/modules/memory/vector | documents/SA4E-467/evidence/kb-vector-suite-467.report.json (ac3b0db8); C:\Users\ASUS\AppData\Local\Temp\opencode\kb-vector-suite-467.report.json | 28 suites; 254 executed; 254 passed; 0 failed; 0 skipped; vector module 36 files/314 tests; no DB mock | ✅ SIGNED | C2 boot-migration condition remains open and carried to Wave 1. |
| AC-B.1 | US-3; UC-03; BR-18 | §3.3 UC-03; I-14, I-21; §9.3 | TC-011, TC-106, TC-209, TC-303 | npx vitest run src/modules/memory/task-queue/__tests__/dead-letter.test.ts; npx vitest run src/modules/memory/task-queue/__tests__/backlog-drain.test.ts | documents/SA4E-467/TEST-REPORT.md §5 (747c3222) | 70 persisted classes (duplicate_live 49, symbol_not_found 20, invalid_utf8 1); 15302 classified on read | ✅ SIGNED (mechanism) | /enrichment/failures payload extension is not shipped and is not claimed. |
| AC-B.2 | US-3; UC-03; BR-19 | §3.3 UC-03; I-13, I-14, I-18 | TC-014, TC-105 | npm run kb:backlog:metrics (KB_BACKLOG_TARGET_DB=sa4e_db_uat) | documents/KB-RAG-PIPELINE/RUN-LOG.md:2863; documents/SA4E-467/TEST-REPORT.md §5 (747c3222) | scanned=15040; skippedContextOverflow=14886; actionable=154 (91 network + 53 provider_5xx + 10 symbol_not_found); 0 LLM calls | ✅ SIGNED (mechanism only) | 14886 rows were NOT re-queued/enriched; worker UAT remains Wave 1 work. |
| AC-B.3 | US-3; UC-03; BR-20 | §3.3 UC-03; I-15; §9.3 | TC-012 | rg "DELETE FROM" backend/scripts/kb-backlog; npm run kb:backlog:metrics (read-only) | documents/SA4E-467/TEST-REPORT.md §5 (747c3222) | 0 DELETE FROM in 468 scripts; 70 terminal rows retained | ✅ SIGNED | Audit actor B-22 remains open. |
| AC-B.4 | US-5; UC-05; BR-31, BR-32, BR-33 | §3.5 UC-05; I-17, I-23, I-24; §4.3 | TC-017, TC-108 | npx vitest run src/modules/memory/task-queue/__tests__/backlog-hash-groups.test.ts; npm run kb:backlog:metrics (read-only) | documents/SA4E-467/TEST-REPORT.md §5 (747c3222); documents/SA4E-468/TDD.md §7.4.5 (5e5024a4) | 8666 hashed live rows; 0 duplicate groups; exact partial unique index re-verified | ✅ SIGNED (scope) | Global residual 712 remains explained by D28 and was not re-derived. |
| AC-B.5 | US-3; UC-03; BR-21 | §3.3 UC-03; I-16 | TC-013, TC-304, TC-401 | npx vitest run src/modules/memory/task-queue/__tests__/backoff.test.ts | documents/SA4E-467/TEST-REPORT.md §5 (747c3222) | base 5 s, jitter ±20%, clamp 1000..900000 ms, 429 floor 30000 ms; 49 live rows in a backoff window | ✅ SIGNED (curve + claim gate) | The separate TDD §15.2 metric names remain Designed and are not signed. |
| AC-B.6 | US-3; UC-03; BR-22 | §3.3 UC-03; I-15 | TC-012 | npx vitest run src/modules/memory/task-queue/__tests__/dead-letter-write.test.ts | documents/SA4E-467/TEST-REPORT.md §5 (747c3222) | 70 retained dead-lettered rows; status FAILED; dead_lettered_at set; next_attempt_at cleared | ✅ SIGNED | completed_at is not the terminal marker. |
| AC-B.7 | US-3; UC-03; BR-23, BR-25 | §3.3 UC-03; I-13, I-18 | TC-014, TC-104, TC-307 (write-gated, unsigned), TC-607 (carried, unsigned) | npx vitest run src/modules/memory/task-queue/__tests__/backlog-drain.test.ts; npm run kb:backlog:drain:plan (read-only) | documents/KB-RAG-PIPELINE/RUN-LOG.md:2863; documents/SA4E-467/TEST-REPORT.md §5 (747c3222) | Runner manages queue only; 0 LLM calls; PLAN/APPLY shape and bounded/resumable loop shipped | ✅ SIGNED (runner + report shape) | The backlog itself is NOT drained; B-22 actor remains carried. |
| AC-B.8 | US-3; UC-03; BR-24 | §3.3 UC-03; I-11, I-13, I-18 | TC-005, TC-014, TC-017 | npx vitest run src/modules/memory/task-queue/__tests__/backlog-drain.test.ts | documents/SA4E-467/TEST-REPORT.md §5 (747c3222) | BACKLOG_TASK_TYPES=TAG_ENRICHMENT,CODE_ENRICHMENT; VECTOR_EMBEDDING excluded; 467 queue COMPLETED 3416/PENDING 0 | ✅ SIGNED | Story ownership boundary is hard. |
| AC-B.9 | US-3; UC-03; BR-25 | §3.3 UC-03; TDD 468 §8.5–§8.6 | TC-104 (mechanism only; no threshold sign-off) | npm run kb:backlog:metrics (read-only; observational only) | documents/SA4E-468/TDD.md §8.5 (5e5024a4) | Current UAT PENDING=9134 versus proposed PENDING<=100; threshold is a proposal | ⛔ NOT SIGNED (Designed) | SM proposal, not a Wave 0' deliverable; no acceptance claim. |
| AC-B.10 | US-4; UC-04; BR-26, BR-28 | §3.4 UC-04; I-19, I-20; §6.4 | TC-015, TC-107, TC-305 | npx vitest run src/modules/memory/__tests__/IncludeWorkerFindings.unit.test.ts; npx vitest run src/modules/memory/__tests__/IncludeWorkerFindings.it.test.ts | documents/SA4E-467/TEST-REPORT.md §5 (747c3222); documents/SA4E-468/TDD.md §19 (5e5024a4) | 17/17 protecting tests; default false; dispatcher gate before query | ✅ SIGNED (mechanism) | Live MCP transcript blocked by stale instance B-5/Q-D-7. |
| AC-B.11 | US-4; UC-04; BR-27, BR-29 | §3.4 UC-04; I-19, I-20; §6.4 | TC-016, TC-107, TC-208, TC-305 | npx vitest run src/modules/memory/__tests__/IncludeWorkerFindings.unit.test.ts; npx vitest run src/modules/memory/__tests__/IncludeWorkerFindings.it.test.ts | documents/SA4E-467/TEST-REPORT.md §5 (747c3222); documents/SA4E-468/TDD.md §19 (5e5024a4) | Session prefix mandatory; escaped ANDed LIKE; IM-3 proves session A does not read B; WORKER_TASK excluded | ✅ SIGNED (mechanism) | Same live-transcript freshness gap as AC-B.10. |
| AC-B.12 (CLI half) | US-4; UC-06; BR-30 | §3.6 UC-06; I-21, I-22; §5.3 | TC-018, TC-210, TC-306 | KB_BACKLOG_TARGET_DB=sa4e_db_uat npm run kb:backlog:metrics | documents/SA4E-467/TEST-REPORT.md §5 (747c3222); backend/package.json (shipped aliases) | Read-only PLAN snapshot at 2026-12-18T05:12:03.192Z: PENDING 9134, COMPLETED 83249, FAILED 15372, dead-lettered 70 | ✅ SIGNED (CLI only) | HTTP half is a separate unsigned row below. |
| AC-B.13 | US-5; UC-05; BR-33, BR-34, BR-35 | §3.5 UC-05; I-23, I-24; TDD 468 §7.4.5 | TC-017, TC-109 (write-gated, unsigned), TC-307 (write-gated, unsigned) | npx vitest run src/modules/memory/task-queue/__tests__/backlog-hash-probe.test.ts; npx vitest run src/modules/memory/task-queue/__tests__/backlog-hash-tx.rollback.test.ts | documents/SA4E-468/TDD.md §7.4.5 (5e5024a4); documents/SA4E-467/TEST-REPORT.md §5 (747c3222) | Canonical duplicate groups=0; quoted 23505 inside rollback; quoted row invariant 110590 -> 110590 | ✅ SIGNED (2 residuals noted) | .2 global residual and .3 failing INSERT were not re-executed because they are writes. |
| AC-B.12 (HTTP half) | US-4; UC-06; BR-30 | §3.6 UC-06; §5.2; §7.3 | TC-211 (deferred, unsigned), TC-606 (carried, unsigned) | rg "collectBacklogMetrics" backend/src/server; source/route-contract review | documents/SA4E-468/TDD.md §11.3 (5e5024a4); documents/SA4E-467/FSD.md §3.6 | No route caller; endpoint unmounted; no live HTTP evidence | ⛔ DEFERRED | Requires B-21/C5 guard and B-16 redaction before mount. |
| AC-A.1.8 / AC1.8 (web ingest) | SA4E-460 conditional; Wave 1 | Not in TDD 467 §15; FSD boundary §11.3 | — | — (no Wave 0' suite) | documents/SA4E-467/BRD.md §8.2; documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md:197 | No Wave 0' implementation or evidence | ⛔ NOT SIGNED — backlog → Wave 1 | Conditional AC of SA4E-460, not an AC of this wave; no test is invented here. |

---

## 3. Coverage summary

| Coverage dimension | Result | Status |
|--------------------|--------|--------|
| Acceptance criteria signed | 24/24 (100%) have >=1 STC TC and >=1 evidence file | ✅ |
| RTM AC/scope rows | 27/27 (100%) documented | ✅ |
| FSD use cases | UC-01…UC-06 = 6/6 (100%) | ✅ |
| FSD business rules | BR-01…BR-35 = 35/35 (100%) | ✅ |
| Test cases linked to at least one AC row | 60/60 (100%); no orphan TC | ✅ |
| Acceptance criteria not signed | 3: AC-B.9 (Designed), HTTP half AC-B.12 (DEFERRED), AC-A.1.8/AC1.8 (Wave 1) | ✅ explicit |
| Open security conditions | 6: C2, B-19, B-20, B-21, B-22, B-16 — planned in TC-603…TC-607 and TC-207 | ✅ carried, unsigned |
| FSD §9.1 guard codes | 23 codes listed; 9 have a dedicated signed TC, 14 are implemented and exercised by automated guard tests but have **no dedicated TC** | ✅ carried to Wave 1/2 (STC §11.4, D14) |
| CSV test-data coverage | 5 files; 72 data rows; 60/60 TC IDs present | ✅ |
| Canonical evidence freshness | C-2 chain at ac3b0db8; measuredAt 2026-12-17T18:52:09.008Z for the suite | ✅ |

---

## 4. Doc-level traceability — D44 dossier

| AC group | BRD | FSD | TDD | STP | STC | RTM | TEST-REPORT | Evidence | STATUS |
|----------|-----|-----|-----|-----|-----|-----|-------------|----------|--------|
| AC-A.1…A.10 | documents/SA4E-467/BRD.md US-1/US-2 | documents/SA4E-467/FSD.md UC-01/UC-02 | documents/SA4E-467/TDD.md v3.3 §15, §16 | documents/SA4E-467/STP.md §2–§4 | documents/SA4E-467/STC.md TC-001…TC-104, TC-206, TC-300…TC-302, TC-400, TC-600…TC-605 | documents/SA4E-467/RTM.md rows AC-A | documents/SA4E-467/TEST-REPORT.md §4 | documents/SA4E-467/evidence/kb-vector-*.report.json (ac3b0db8) | documents/SA4E-467/STATUS.json |
| AC-B.1…B.13 | documents/SA4E-467/BRD.md US-3/US-4/US-5 | documents/SA4E-467/FSD.md UC-03…UC-06 | documents/SA4E-468/TDD.md v1.4 §19 | documents/SA4E-467/STP.md §2–§4 | documents/SA4E-467/STC.md TC-011…TC-018, TC-105…TC-109, TC-209…TC-211, TC-303…TC-307, TC-401, TC-606, TC-607 | documents/SA4E-467/RTM.md rows AC-B | documents/SA4E-467/TEST-REPORT.md §5 | documents/SA4E-467/TEST-REPORT.md (747c3222); documents/SA4E-468/TDD.md (5e5024a4); documents/KB-RAG-PIPELINE/RUN-LOG.md | documents/SA4E-467/STATUS.json |
| Security carry-over | documents/SA4E-467/BRD.md §8.2 | documents/SA4E-467/FSD.md §7.3, §9.5, §10.2 | documents/SA4E-467/TDD.md; documents/SA4E-468/TDD.md | documents/SA4E-467/STP.md §7, §10.3 | documents/SA4E-467/STC.md TC-207, TC-603…TC-607 | documents/SA4E-467/RTM.md Deviations §6 | documents/SA4E-467/TEST-REPORT.md risks/defects | documents/SA4E-467/SECURITY-REVIEW.md; SECURITY-ASSESSMENT.md (c15ef45f) | documents/SA4E-467/STATUS.json |
| Deferred / Wave 1 scope | documents/SA4E-467/BRD.md §8.2 | documents/SA4E-467/FSD.md §11.3 | documents/SA4E-468/TDD.md §8.5/§11.3 | documents/SA4E-467/STP.md §3.2 | documents/SA4E-467/STC.md TC-211, TC-606 | documents/SA4E-467/RTM.md rows 25–27 | documents/SA4E-467/TEST-REPORT.md §8.2 | TDD 468 (5e5024a4); SA4E-460 plan | documents/SA4E-467/STATUS.json |

---

## 5. Test-data coverage map

| CSV | Rows | TC IDs covered | Domain |
|-----|------|---------------|--------|
| documents/SA4E-467/test-data/vector-migration-cases.csv | 22 | TC-001…TC-004, TC-006…TC-010, TC-101, TC-102, TC-103, TC-206, TC-300, TC-301, TC-302, TC-400, TC-403, TC-600…TC-602 | Migration/corpus/ANN/benchmark/boundary |
| documents/SA4E-467/test-data/backlog-error-classes.csv | 14 | TC-011…TC-014, TC-105…TC-107, TC-109, TC-209, TC-303, TC-304, TC-305, TC-401 | Error taxonomy and measured UAT counts |
| documents/SA4E-467/test-data/backlog-task-ownership.csv | 10 | TC-005, TC-015…TC-017, TC-105, TC-107, TC-108, TC-208, TC-305 | Queue/search ownership and session/type scope |
| documents/SA4E-467/test-data/cli-safety-matrix.csv | 20 | TC-018, TC-104, TC-200…TC-211, TC-306, TC-307, TC-402, TC-403, TC-603…TC-607 | Alias/guard/refusal/carried-condition matrix |
| documents/SA4E-467/test-data/drift-percentile-fixtures.csv | 6 | TC-100, TC-302, TC-400, TC-602 | V-6′ measured and negative fixtures |
| **Total** | **72** | **60/60 unique TC IDs** | **5 domains** |

---

## 6. Deviations & open items

| ID | Deviation / open item | Impact | Treatment / owner / wave |
|----|----------------------|--------|--------------------------|
| D1 | AC-B.2 is signed at mechanism level only: 14886 context_overflow rows were not re-queued/enriched; 0 LLM calls were made. | The business outcome is not proven. | Worker UAT in Wave 1; TC-014/TC-105 keep the boundary explicit. |
| D2 | AC-B.13.2/13.3 were not re-executed: the global residual and real 23505 INSERT require writes. | Two sub-items rely on the committed TDD transcript. | TC-109/TC-307 remain NOT EXECUTED (write-gated). |
| D3 | O-1: prod migration 009 is already present through the application boot path. | Prod schema write bypassed the deploy gate. | C2 and DPG reconciliation; no schema rollback. |
| D4 | B-5 / Q-D-7: the running HTTP/MCP instance is stale; its 404s are freshness evidence, not functional results. | No fresh live HTTP transcript in this round. | TC-602 is BLOCKED; recapture in Wave 1. |
| D5 | UG-1: UG §5 evidence predates C-1. | UG screenshot/API evidence is stale. | DEV/BA re-capture; outside this QA document scope. |
| D6 | B-12/B-14: code-indexer stall is pre-existing. | No wave attribution. | Monitor as a separate backlog item. |
| D7 | B-15: the shared migration limit fallback is unbounded. | Accidental large migration risk. | Explicit reviewed budget; Wave 1 refusal/bound test; TC-403 is open. |
| D8 | Q-D-3: TDD 467 names npm run kb:vector:check-suite, which does not exist. | Runbook command is misleading. | Real command: node scripts/kb-vector-store/check-suite-467.mjs; SA owns amendment. |
| D9 | Host runtime is Node 24.23.0 while backend/package.json declares Node 22.23.4. | Gate portability risk. | Record only; rerun in the production runtime profile if required. |
| D10 | Live G-0 counted pending_tasks=109088 versus canonical 109052; knowledge_vectors remains 0 rows/6 columns/0 HNSW. | Live queue drift is not a 467 write. | Cite both with timestamps; do not rewrite canonical evidence. |
| D11 | Current read-only metrics show symbol_not_found=292 on-read and one empty-hash duplicate group, while the canonical persisted split is 20 symbol rows and zero duplicate groups on the hashed population. | The scopes/measurement bases differ. | CSV labels the basis; canonical sign-off is unchanged. |
| D12 | Six security conditions remain open: C2, B-19, B-20, B-21, B-22, B-16. | Conditional security pass remains conditional. | TC-207 and TC-603…TC-607 are CARRIED TO WAVE 1-2 and unsigned. |
| D13 | B-11 repo-suite failures/flakes are outside the 467/468 diff. | Global CI noise. | G-1/G-2 are the wave gates; no attribution to Wave 0'. |
| D14 | 14 FSD §9.1 guard/error codes (backlog side: MODE_CONFLICT, PROD_NOT_ALLOWED, WRITE_NOT_ALLOWED, BACKUP_NOT_VERIFIED, FIX_NOT_DEPLOYED, MIGRATION_MISSING, PROJECT_REQUIRED, DUPLICATE_RESOLUTION_PENDING, PROBE_WRITE_LEAK, generic REFUSED; vector side: BENCH_STALE_CORPUS, V7_PROOF_INVALID, CONTENT_HASH_COLUMN_MISSING, EXTENSION_MISSING) have no dedicated TC in this STC. | The refusal-code matrix is not 100 % case-covered in Wave 0'. | Implemented and exercised by automated guard tests (STC §11.4 table); dedicated cases carried to Wave 1/2 and unsigned. No signed AC depends on them; `KB_BACKLOG_FIX_NOT_DEPLOYED` only supports the already mechanism-level AC-B.2. |
| D15 | TDD 467 §8.3 words `KB_VECTOR_LIMIT` as a "positive integer", while the shipped drain budget resolver accepts an integer `>= 0` and refuses `0` only for `scope=stale` (asserted by `drain-scope.test.ts`, executed in G-1). | A spec-vs-implementation wording drift on the drain budget. | TC-205/TC-402 follow the shipped implementation + unit test (the executable contract) and state the `scope=all`+0 acceptance explicitly; the TDD wording is tracked with Q-D-3 for an SA amendment. |

---

## 7. Sign-off

| Role | Decision | Date | Notes |
|------|----------|------|-------|
| QA Agent | Prepared | 2026-12-18 | 27 rows; 24 signed rows with TC+evidence; three unsigned rows explicit |
| BA Agent | ☑ **APPROVED** | 2026-12-18 | Business-coverage review round 2/2 — all 6 round-1 findings (D1–D6) verified fixed; no new defect introduced |
| SM Agent | ☐ Test-planning gate approved | — | Required after BA verdict |

---

**Prepared by:** QA Agent · 2026-12-18 · QA gate re-run baseline HEAD `35c7f7b4` (artefacts committed on top of `b6e9d389`) · BA verdict APPROVED.

## Sync after the SA4E-459 fixes (2026-12-24)
- AC-A.3 / A.6: the entry-level ANN search is now called from the hybrid vector leg with a project predicate (B-20), only when `KB_HYBRID_SEARCH_ENABLED` is on. Test: `vector/__tests__/kb-vector-b20-parity.it.test.ts` (SQLite and PG top-k parity; the PG part skips when PG is unreachable).
- AC-A.9: "migrate twice" test M-9 in `vector/__tests__/vector-migrate.it.test.ts` (PG; runs only against a reachable PG).
- AC-A.10: one drain implementation remains (the `.mjs` runner); the unused `vector-drain.ts` copy was merged.
- AC-A.2: the apply artefact does not exist for production. Production migration is a user action (`.agents/tasks/sa4e-459-fixes/user-actions.md`, P-1..P-5).


## Addendum 2026-12-24 — ma trận truy vết AC → test → kết quả (SA4E-459 Wave D, HEAD `d4ea1cef`)
| AC | Verdict | Code | Test | Ghi chú |
|---|---|---|---|---|
| A.1 / A.1b / A.1c | PASS | `scripts/kb-vector-store/*` | UAT evidence `documents/SA4E-467/evidence/` | |
| A.2 Drain VECTOR_EMBEDDING về 0 | PARTIAL (giải thích) | Một đường drain duy nhất (`scripts/kb-vector-store/lib/drain`) | drain plan/apply tests | Blocker: production-only (apply ghi dữ liệu, cần cửa sổ bảo trì) — `user-actions.md` P-1..P-5 |
| A.3 HNSW + planner dùng index | PASS | migration 008 | UAT EXPLAIN evidence | |
| A.4 / A.5 p95 ≥5×, recall ≥0,95 | PASS | ANN | UAT benchmark evidence | |
| A.6 Index lỗi ⇒ exact-scan + log | PASS | `vector-search.ts`, `ann-circuit-breaker.ts` | `kb-ann-search.it.test.ts` (PG) | |
| A.7 Sai dim/model ⇒ skip + log | PASS | `vector-search.ts` | IT PG | |
| A.8 Idempotent | PASS | migrate | migrate-twice (M-9) | |
| A.9 Parity SQLite + PG | PASS | | `kb-vector-b20-parity.it` + 40 file PG (thực thi) | |
| A.10 UT + IT chạy thật | PASS | | 319 test của 467, PG thật | |

