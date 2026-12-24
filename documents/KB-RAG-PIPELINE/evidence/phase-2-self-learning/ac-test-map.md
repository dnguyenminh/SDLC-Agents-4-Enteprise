# SA4E-474 - AC to test map and run evidence (2026-12-24 20:29)

Pointer copy of `documents/KB-RAG-PIPELINE/evidence/phase-2-self-learning/` (H.9). Fake LLM; SQLite + PostgreSQL (isolated schema on sa4e_db_uat, dropped after the run).

Root cause of the empty tables: `citations` had a writer but no real answer path was feeding it; `quality_scores` had NO writer at all (only a stub returning `Score: 100/100` and random numbers in the admin page); `kb_promotion_queue` scan needed citations + quality that never existed; rejected candidates had no cooldown; the admin approve/reject UI used an in-memory array.

| AC | Proof |
|----|-------|
| H.1 citation rows real, fake rejected | `self-learning.integration.test.ts` > one cited answer writes a real citation row (context `docs/cache.md#TTL, chunk 1`) and a fabricated citation writes none |
| H.2 scores vary with signals | `self-learning.unit.test.ts` > QualityScorer (5 dimensions react to their own signal; weak vs strong differ) + writer test (two entries, different rows, `knowledge_entries.quality_score` synced) |
| H.3 candidates reach queue PENDING; approve USER->PROJECT | integration > two citing answers queue PENDING; approve moves scope to PROJECT; `admin.self-learning.test.ts` > queue lists, approve sets APPROVED + PROJECT |
| H.4 cooldown + junk | integration > rejected candidate not re-proposed during cooldown, re-proposed after; junk (blank summary / quality < floor) never enters; route test > reject sets future `cooldown_until`; `ScopePromotionService.test.ts` updated (reject now sets cooldown) |
| H.5 mem_outcome changes score and ranking | integration > outcomes flip the ranking of two equal entries (`CompositeScorer.prime`) and change `quality_scores` |
| H.6 four counters from API/CLI | `unit` stats test; `GET /api/admin/kb/self-learning/stats` (route test); `npm run kb:selflearning:stats`; counters shown in the admin KB Quality page |
| H.7 no PII/secret | integration > masking test (email in source file name, secret in review comment never stored); dimensions are numbers only (unit) |
| H.8 SQLite/PG parity | `self-learning.parity.test.ts` (same scenario, results `toEqual`); PG run below |
| H.9 evidence | this directory |
| Flag off = no writes | integration > flag off: citations written, no score, no queue row |
| Config screen | `admin.config-kbrag-b2.test.ts` (4 selfLearning keys: `selfLearningEnabled`, `selfLearningCooldownDays`, `selfLearningJunkQualityFloor`, `selfLearningMinSummaryChars`) |

Defaults: `selfLearningEnabled=false` (opt-in, like the other kbRag flags; turn it on in the admin Configuration screen to start filling the tables).

## Backend run (SQLite): 6 files, 49 passed, 1 skipped (the PG case when no TEST_PG_URL)
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScorer (AC-H.2) > different signal sets give different dimensions and totals 3ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScorer (AC-H.2) > dimension citation reacts to its own signal only 0ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScorer (AC-H.2) > dimension outcome reacts to its own signal only 0ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScorer (AC-H.2) > dimension usage reacts to its own signal only 0ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScorer (AC-H.2) > dimension substance reacts to its own signal only 0ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScorer (AC-H.2) > recency decays with age and every dimension stays in [0, 100] 4ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScorer (AC-H.2) > failed outcomes lower the outcome dimension below the neutral prior 0ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScoreWriter + stats (SQLite) > scores two entries with different signals into different rows and syncs knowledge_entries.quality_score 88ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > scanForPromotionCandidates > detects entry meeting 2+ criteria 86ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > scanForPromotionCandidates > skips entry meeting only 1 criterion 12ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScoreWriter + stats (SQLite) > re-scoring upserts (one row per entry) and returns null for an unknown entry 17ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScoreWriter + stats (SQLite) > dimensions column holds numbers only — a PII-bearing entry cannot leak into it (AC-H.7) 13ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScoreWriter + stats (SQLite) > stats: the four counters follow the real tables (AC-H.6) 17ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.unit.test.ts > QualityScoreWriter + stats (SQLite) > stats without a promotion table counts zero candidates (no throw) 10ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > scanForPromotionCandidates > skips entries younger than 24h 13ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > scanForPromotionCandidates > skips already-queued entries 17ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > approve > changes entry scope USER to PROJECT 16ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > approve > returns false for non-pending 7ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > reject > SA4E-474 AC-H.4: reject keeps the scope and sets a cooldown (entry NOT re-scannable) 15ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > promoteOnMerge > promotes matching USER entries 22ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > promoteOnMerge > skips non-USER entries (not matched by query) 13ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > requestSharedPromotion > creates PENDING for PROJECT entry 10ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > requestSharedPromotion > returns false for USER entry 11ms
✓ |unit| src/modules/memory/__tests__/ScopePromotionService.test.ts > ScopePromotionService > requestSharedPromotion > blocks duplicate 16ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.integration.test.ts > answer -> citations -> score -> promotion candidate (H.1-H.3, H.6) > one cited answer writes a real citation row and a fabricated citation writes none (H.1) 135ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.integration.test.ts > answer -> citations -> score -> promotion candidate (H.1-H.3, H.6) > cited answers score the entry and two citing answers queue it PENDING (H.2, H.3, H.6) 40ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.integration.test.ts > answer -> citations -> score -> promotion candidate (H.1-H.3, H.6) > admin approve moves USER -> PROJECT; reject sets a cooldown the next scan honours (H.3, H.4) 33ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.integration.test.ts > answer -> citations -> score -> promotion candidate (H.1-H.3, H.6) > a rejected candidate is not re-proposed during cooldown but is after it expires (H.4) 37ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.integration.test.ts > answer -> citations -> score -> promotion candidate (H.1-H.3, H.6) > junk (blank summary or quality under the floor) never enters the queue (H.4) 39ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.integration.test.ts > answer -> citations -> score -> promotion candidate (H.1-H.3, H.6) > flag off: citations are still written but no score and no queue row (guard) 31ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.integration.test.ts > mem_outcome -> score + composite ranking (H.5) > outcomes change the quality score and the ranking position of the same entry 48ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.integration.test.ts > masking (H.7) > no PII/secret reaches citations.context, kb_promotion_queue.review_comment or reason 29ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.parity.test.ts > self-learning parity > SQLite scenario produces the reference result 143ms
↓ |unit| src/modules/memory/self-learning/__tests__/self-learning.parity.test.ts > self-learning parity > PostgreSQL (isolated schema) > gives the same result as SQLite (AC-H.8) 2ms
✓ |unit| src/server/routes/__tests__/admin.self-learning.test.ts > self-learning admin routes > stats returns the four counters, requires auth 10ms
✓ |unit| src/server/routes/__tests__/admin.self-learning.test.ts > self-learning admin routes > queue lists the PENDING candidate; approve sets APPROVED and scope PROJECT 21ms
✓ |unit| src/server/routes/__tests__/admin.self-learning.test.ts > self-learning admin routes > reject sets REJECTED with a cooldown_until in the future 9ms
✓ |unit| src/server/routes/__tests__/admin.self-learning.test.ts > self-learning admin routes > invalid body is 400, unknown candidate is 404 14ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > GET lists every B2 key with default, env var and no restart flag 18ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > PATCH selfRagEnabled = true applies without restart; invalid "maybe" is 400 20ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > PATCH selfRagRetrieveThreshold = 0.7 applies without restart; invalid 1.5 is 400 18ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > PATCH selfRagSegmentThreshold = 0.4 applies without restart; invalid -0.1 is 400 14ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > PATCH selfRagMaxRetryRounds = 3 applies without restart; invalid 9 is 400 17ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > PATCH selfRagRetryTokenBudget = 500 applies without restart; invalid 50 is 400 13ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > PATCH selfRagGraderTimeoutMs = 1000 applies without restart; invalid 10 is 400 18ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > PATCH selfLearningEnabled = true applies without restart; invalid 2 is 400 16ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > PATCH selfLearningCooldownDays = 14 applies without restart; invalid 0 is 400 14ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > PATCH selfLearningJunkQualityFloor = 40 applies without restart; invalid 101 is 400 15ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > PATCH selfLearningMinSummaryChars = 8 applies without restart; invalid 0 is 400 14ms
✓ |unit| src/server/routes/__tests__/admin.config-kbrag-b2.test.ts > Admin config — kbRag B2 settings (472/474) > the admin SPA renders the B2 keys through the generic kbRag renderer 4ms

## PostgreSQL parity run (TEST_PG_URL = sa4e_db_uat, isolated schema `sa4e_pg_rt_<uuid>`)
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.parity.test.ts > self-learning parity > SQLite scenario produces the reference result 88ms
✓ |unit| src/modules/memory/self-learning/__tests__/self-learning.parity.test.ts > self-learning parity > PostgreSQL (isolated schema) > gives the same result as SQLite (AC-H.8) 140ms
