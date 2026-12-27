# SA4E-459 — Real-LLM Citation Pass Rate: Before / After

- Date: 2026-12-26 · Branch `SA4E-445` · Commit `9dc8d99a`
- Provider: LM Studio `http://localhost:1234/v1`, model `qwen-text` (loaded), 3 runs/scenario
- Command: `cd backend; $env:LMSTUDIO_URL='http://localhost:1234/v1'; $env:LMSTUDIO_EVIDENCE_ROOT='<repo>'; npx vitest run src/modules/memory/__tests__/lmstudio/generation.lmstudio.it.test.ts`

## Citation pass rate (verifiable cited answers)

| Scenario | BEFORE pass | BEFORE cited runs | AFTER pass | AFTER cited runs | AFTER matchType |
|---|---:|---:|---:|---:|---|
| `cited-answer-en` (EN question / EN corpus) | 3/3 | 3/3 | 3/3 | 3/3 | `verbatim` ×3 |
| `paraphrase-citation-safe-failure-vi` (VI question / VI corpus, paraphrased) | 3/3 | **0/3** | 3/3 | **3/3** | `entity_overlap` ×3 |
| `cross-language-citation-safe-failure` (VI question / EN corpus) | 2/3 | **0/3** | **3/3** | **3/3** | `entity_overlap` ×3 |

- Hallucinated `entry_id` warnings (`not_in_context`): **0** in every scenario.
- Every citation in the AFTER run carries `matchType`; `entity_overlap` citations store a **verbatim sentence from the corpus segment** as evidence quote (strict number/identifier + content-word overlap, never empty overlap).

## All 7 scenarios (no regression)

| Scenario | BEFORE | AFTER |
|---|---:|---:|
| cited-answer-en | 3/3 | 3/3 |
| paraphrase-citation-safe-failure-vi | 3/3 | 3/3 |
| cross-language-citation-safe-failure | 2/3 | **3/3** |
| refusal-missing-context | 3/3 | 3/3 |
| enough-context-loop-rewrite | 3/3 | 3/3 |
| prompt-injection-document | 3/3 | 3/3 |
| output-guard-leak | 3/3 | 3/3 |

**Result:** 8/8 tests passed, 0 security regressions (injection + output-guard canary still 3/3), and Vietnamese/cross-language verifiable citation coverage moved from **0/6 → 6/6** runs.

Evidence:
- `documents/SA4E-462/evidence/lmstudio-generation-evidence.before.json` (baseline, commit `178efbd5`)
- `documents/SA4E-462/evidence/lmstudio-generation-evidence.json` (after `9dc8d99a`)
