# RTM — SA4E-472 Self-RAG retrieval gate (extension)



## Addendum 2026-12-24 — ma trận truy vết AC → test → kết quả (SA4E-459 Wave D, HEAD `d4ea1cef`)
| AC | Verdict | Code | Test | Ghi chú |
|---|---|---|---|---|
| F.1 Node trước tool loop | PASS | `extension/src/chat/engine/rag-grader-nodes.ts`, `create-host-surface.ts` (`7ab9bf29`) | `turn-executor-retrieval-gate.composition.test.ts` | |
| F.2 Bỏ qua tra cứu khi không cần | PASS | | `rag-grader-nodes.test.ts`, composition SKIP | |
| F.3 Chấm từng đoạn, bỏ đoạn lạc đề | PASS | | segment scoring tests | |
| F.4 Retry có giới hạn + log | PASS | | retry tests, `rag-grader.e2e.test.ts` | |
| F.5 Suite cũ xanh | PASS | | extension 103 file / 764 test | |
| F.6 Log quyết định, không nội dung nhạy cảm | PASS | | log redaction test | |
| F.7 Tài liệu Langgraph khớp code | PASS | `documents/SA4E-125/Langgraph-Module-Reference.md` | | |
| F.8 Test mỗi nhánh + bằng chứng chạy thật | PARTIAL (giải thích) | | Mọi nhánh quyết định có test (LLM giả) | Blocker: không có LLM không-production — U-C1 |
| Màn hình cấu hình | PASS | `kbRag.selfRag*` | `admin.config-kbrag-b2.test.ts`; ảnh thật UG 472 | |

