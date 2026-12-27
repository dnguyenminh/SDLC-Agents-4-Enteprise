# SA4E-478 — AC → test map (Wave B3)

Run: `cd backend; npx vitest run src/modules/memory/ingest/web src/server/routes/__tests__/admin.config-kbrag-b3.test.ts`

Code: `backend/src/modules/memory/ingest/web/` (SsrfGuard, WebFetcher, web-http, HtmlToMarkdown, MassInsertDetector, WebIngestService, models/WebIngestTypes), MCP tool `mem_ingest_url` (`definitions/web-ingest.ts`, `dispatchers/web-ingest.ts`), admin route `POST /api/admin/kb/web-ingest` (`server/routes/admin/kb-web-ingest.ts`), trust tier `web` in `security/TrustTierClassifier.ts`.

| AC | Test file → test | Level |
|---|---|---|
| 1.8.1 allowlist before fetch, logged, nothing created | `WebIngestService.it.test.ts` → non-allowlisted domain (fetcher never called, BLOCK audit by reason code, 0 rows in entries/chunks/vectors/quarantine); `web-ingest.e2e.test.ts` | IT/E2E |
| 1.8.2 allowlisted URL → markdown → entry | `WebIngestService.it.test.ts`; `web-ingest.e2e.test.ts` (real fetcher, redirect); `HtmlToMarkdown.unit.test.ts` | IT/E2E/UT |
| 1.8.3 provenance non-null | `WebIngestService.it.test.ts` → `WebProvenanceSchema` on `structured_map.provenance` (url, fetchedAt, contentHash, source=web, trustTier=web, actor) | IT |
| 1.8.4 SSRF | `SsrfGuard.unit.test.ts` (IPv4/IPv6 tables, decimal/hex/octal, mapped/NAT64/6to4, DNS rebinding with fake resolver, scheme/port/credentials); `WebFetcher.it.test.ts` (local server: private resolution, redirect to private / non-allowlisted / non-http, loop bound); production-policy test in `WebIngestService.it.test.ts` | UT/IT |
| 1.8.5 lifecycle | `WebFetcher.it.test.ts` → timeout, declared + chunked oversize, content-type, charset, retry/backoff (200 ms, 400 ms), 404 not retried | IT |
| 1.8.6 hardening | `WebIngestService.it.test.ts` → secret masked + scan of every table = 0 findings; injection ⇒ blocked quarantine; quarantine hold with tier web; INGEST_URL audit with actor; project isolation | IT |
| 1.8.7 mass insert | `WebIngestService.it.test.ts` → burst blocked + audited, other host unaffected | IT |
| 1.8.8 idempotency | `WebIngestService.it.test.ts` → UNCHANGED, replace on changed hash, FK order/no orphan quarantine | IT |
| Parity | `multimodal-web.parity.test.ts` | parity |
| Config + admin API | `admin.config-kbrag-b3.test.ts` → 7 webIngest keys PATCHable; POST route 401/400/200 + status mapping | IT |

## Notes
- Tier `web`: `knowledge_quarantine.trust_tier` / `knowledge_chunk.trust_tier` have CHECK constraints (migration 010: trusted | unverified | suspicious). Widening a CHECK needs a controlled migration (ledger + backup), so the hold row stores `unverified` with `reason_code = KB_TRUST_WEB`; the provenance carries `trustTier: web`. A follow-up controlled migration can widen the CHECK if a literal `web` column value is required.
- The web page is HELD (quarantined) until a reviewer promotes it; it is not searchable before that (AC4.4).
- Disabled by default (`kbRag.webIngestEnabled=false`); empty allowlist rejects everything.
- The PostgreSQL parity leg was NOT run by the author (no `TEST_PG_URL` in the session); run it on UAT with `TEST_PG_URL` set.
