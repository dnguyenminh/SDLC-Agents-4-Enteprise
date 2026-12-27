# Review D (pass 2) - SA4E-459 wave D, branch SA4E-445 @ 4ffb7c27
Verdict: APPROVED. Recorded results read from commit messages, wave-D-report.md, d-tsc.log, d-vt4-by-ticket.json, verify-attach.txt. No suite re-run.

## Prior blockers re-checked
1. SA4E-462 UG: rewritten (84 lines). No "pre-implementation / not implemented" text. Steps use Buoc/Thao tac/Ket qua tables with real transcripts. Only one `[EVIDENCE REQUIRED]` remains (line 57), for the real-LLM answer (AC3.9), which is recorded as blocked in user-actions.md U-C1.
2. SA4E-468 UG: rewritten (80 lines). Config / error-class / endpoint / error-code sections are gone. Four User Actions tables, symptom-based troubleshooting, links to TDD.
3. SA4E-467 UG: re-verified. Commit message records real runs of kb:vector:verify (V-1 fails only on a stale total-row count; safety checks pass). The caveat is in user-actions.md section 6. The DOCX was re-attached and KB re-ingested.
4. AC report 7.4: 468 rows B.2/B.3/B.9/B.13 now cite P-5..P-7 and user-actions sections 1 and 4. B.12 cites the labelled query set in section 4. P-8 is only cited for 471.

## Requirements
- tsc --noEmit is 0 errors (d-tsc.log; no code changed since d4ea1cef). Vitest on touched modules: 2,941 tests, 0 failed, 1 skipped (SA4E-413, needs DATABASE_URL, deliberately unset). Per-ticket results all 0 failed. PG parity ran on isolated UAT schemas.
- KB_HYBRID_SEARCH_ENABLED is in Configuration -> kbRag, editable, with tests and real screenshots. The default-off decision is recorded in 7.3.
- AC report section 7 covers 460-463, 467-474, 478. It has 0 FAIL. Every PARTIAL names an environment blocker (no non-production LLM, production/UAT writes, labelled query set) and points to user-actions.md. The FAIL at line 405 sits in the historical pre-fix section 2, which sections 6 and 7 supersede.
- Docs were exported, attached and ingested with 0 remaining failures. No Jira transition, no push.
- git status shows only baseline entries. The extension peer files and UG.md for 461 from the baseline are now committed or clean, so nothing new is dirty.

## Blockers
None.
