# Review B3 — SA4E-473 / SA4E-478 (commit 805738e1)

Verdict: APPROVED. No blockers.

Evidence (recorded results, suites not re-run): commit message reports backend tsc 0 errors, vitest 338 files / 2478 passed / 8 skipped (real tesseract OCR, fake-Ollama E2E, local-server web fetch). PG parity leg skipped (no TEST_PG_URL); the SQLite leg passed. The AC maps state that PG runs on UAT isolated schemas, which matches the task.

Checked:
- 473: .drawio is parsed from XML with no model. OCR runs first through ConvertToolResolver, then the VLM through the configured LLMService. LLMInitializer wires setLlmService in production, not only in tests. With no tool and no provider the status is OCR_VLM_NOT_CONFIGURED and 0 entries are created. Empty or failed VLM output is an explicit refusal, never invented text. Provenance is stored in structured_map and tags. Size and timeout limits apply. content_base64 for binaries is staged as bytes. Text goes through the shared ingestResolvedContent path (masking, injection leads to blocked quarantine).
- 478: web ingest is disabled by default and an empty allowlist rejects everything. Allowlist and scheme/port checks run before any request. Every redirect hop is re-validated. DNS answers must all be public and the connection is pinned to the validated address. IPv4/IPv6 blocks cover mapped, NAT64 and 6to4 forms. Body is read with a byte cap, a deadline and identity encoding only, and content-type is checked before the body is read. Retries back off exponentially. The admin route requires auth and KB_WRITE, and the MCP and route paths share one handler. Tier web is held in quarantine as unverified with reason KB_TRUST_WEB, without touching the CHECK constraint. Mass-insert detection and content_hash idempotency are present.
- Config: 11 new kbRag keys plus a read-only ocrProviderStatus row in the admin config screen, covered by admin.config-kbrag-b3.test.ts.
- AC to test maps exist for both tickets (documents/SA4E-473 and SA4E-478 evidence/ac-test-map.md). The unit, IT, E2E with fake LLM and parity levels are all present.
- Scope: the diff is confined to memory ingest, config and the admin route, plus fixtures and evidence.

Non-blocking note: the PG parity leg must be run on UAT as documented.
