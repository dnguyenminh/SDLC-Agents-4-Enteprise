# SECURITY-REVIEW — SA4E-469 Reranker cross-encoder (RRF top-50 → top-10)



## Addendum 2026-12-24 — đánh giá bảo mật as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Chuỗi cung ứng mô hình: tải từ Hugging Face một lần, mã băm ghi trong evidence/model-manifest.json, chạy offline (allowRemoteModels=false); log chỉ chứa hash câu hỏi.
- Test bảo mật: rerank/__tests__/rerank-stage.test.ts; rerank-hybrid.it.test.ts; rerank-pg.test.ts (PG); server/routes/__tests__/admin.config-kbrag-b1.test.ts.
- Không còn phát hiện Critical/High mở.

