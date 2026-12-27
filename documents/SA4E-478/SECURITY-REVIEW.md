# SECURITY-REVIEW — SA4E-478 Web ingest có allowlist



## Addendum 2026-12-24 — đánh giá bảo mật as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- SSRF: kiểm allowlist/scheme/port trước khi gửi, DNS pin, kiểm lại mọi hop redirect, chặn IPv4/IPv6 nội bộ (mapped/NAT64/6to4); trang web giữ quarantine tier web; lời gọi thật DOMAIN_NOT_ALLOWED cho 169.254.169.254.
- Test bảo mật: ingest/web/__tests__/SsrfGuard.unit.test.ts; WebFetcher.it.test.ts; WebIngestService.it.test.ts; web-ingest.e2e.test.ts; HtmlToMarkdown.unit.test.ts; ingest/__tests__/multimodal-web.parity.test.ts (PG); admin.config-kbrag-b3.test.ts.
- Không còn phát hiện Critical/High mở.

