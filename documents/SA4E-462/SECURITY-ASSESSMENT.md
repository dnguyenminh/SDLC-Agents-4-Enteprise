# SECURITY-ASSESSMENT — SA4E-462 Generation Service (2026-12-24)
> Scope: the generation path (`generation/*`, `/api/v1/generate`, `mem_generate`). Static review of the code and the automated tests listed in `TEST-REPORT.md`. No penetration test was run.

| Control | Implementation | Test |
|---|---|---|
| Untrusted context and question | `generation/ContextHardening.ts` marks retrieved documents and the question as data; the prompt keeps a data delimiter | `GenerationService.antihack.it.test.ts` |
| Output validation | `security/OutputGuard.ts` via `GenerationAnswerStage`: system-prompt echo or raw credential gives `OUTPUT_BLOCKED` and a BLOCK audit row (codes only) | same |
| Query cap and rate limit | `security/RateLimiter.ts`; HTTP 413 / 429 | `generate-routes.antihack.it.test.ts` |
| Tenant scope of citations | `mem_citations` is scoped by tenant (commit fd3dee9c); an unknown project fails closed | `GenerationService.citations.it.test.ts` |
| Audit | CITATION, CONTEXT_BUILD, BLOCK rows with actor and project | `GenerationService.antihack.it.test.ts` |
| Metrics route | RBAC on `/generate/metrics` | `generate-routes.it.test.ts` |

Residual risks: the rate limiter is in-memory per process; injection patterns are a fixed English and Vietnamese list; no real-LLM adversarial run was made. The shared design review is `documents/SA4E-460/SECURITY-REVIEW.md`; the anti-hack gate is `documents/SA4E-463/TEST-REPORT.md`.
