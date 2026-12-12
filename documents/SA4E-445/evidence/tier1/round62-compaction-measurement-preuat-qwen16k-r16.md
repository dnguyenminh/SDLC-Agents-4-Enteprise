# SA4E-445 — Vòng 6.2 compaction measurement — tag `preuat-qwen16k-r16`

- Generated: 2026-12-10T14:21:32.051Z · manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r16.entry.json` · coordTabId: `925b6ff4-df55-43fd-8d80-f682f34d6884`
- Coordinator resolver: `auto-delegation-in-run-window` · run: hardViolations=1 · recommendation=ROLLBACK
- Fold latency budget: 10000 ms / worker

## 1. Bảng 1:1 trip ↔ event `context-compaction`

- workers=11 · trips=11 · events(cặp)=0 · start=0 · end=0 · tỷ lệ 1:1 (events) = 0%
- tripsSource: 'artifact' = bộ đếm do code đang chạy tạo ra (AUTHORITATIVE); 'proxy' = max(evidence, stops) (có thể thổi phồng)
- verdictBlocks = trips ↔ số BLOCK digest đã tới model (proxy trên đĩa của một publication)

|tab8|transcript|trips(evidence)|trips(stops)|trips|tripsSource|events|eventsStarted|eventsEnded|verdict(events)|verdict(blocks)|note|
|---|---|---|---|---|---|---|---|---|---|---|---|
|0d9386d2|2026-12-10T13-39-43-016Z_01a2602e-6528-77bf-80cc-d450f44ef924.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|a65147e5|2026-12-10T13-39-42-995Z_01a2602e-6513-77bf-80cc-d44fe392e628.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|5721867b|2026-12-10T13-42-27-521Z_01a26030-e7c1-77bf-80cc-d453c6b41e6c.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|12b780c3|2026-12-10T13-43-21-099Z_01a26031-b90b-77bf-80cc-d45494574ebc.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|fefd0191|2026-12-10T13-45-01-370Z_01a26033-40ba-77bf-80cc-d4576a34e265.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|d637d48d|2026-12-10T13-46-23-743Z_01a26034-827f-77bf-80cc-d458f532fa58.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|53dd53b8|2026-12-10T13-48-28-668Z_01a26036-6a7c-77bf-80cc-d45a6c1cdc2d.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|af1a8ca8|2026-12-10T13-50-03-087Z_01a26037-db4f-77bf-80cc-d45c79035233.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|9570b9da|2026-12-10T13-53-04-220Z_01a2603a-9edc-77bf-80cc-d45f26a465cf.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|f5560a1f|2026-12-10T13-53-04-318Z_01a2603a-9f3e-77bf-80cc-d4605434fbcd.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|0f161a4a|2026-12-10T13-57-03-040Z_01a2603e-43c0-77bf-80cc-d46222682ea6.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|

## 2. Digest thực sự được inject

- workers có digest: 11 / 11 · tổng digest inject: 11

|tab8|trips|digestInjected|có digest?|
|---|---|---|---|
|0d9386d2|1|1|YES|
|a65147e5|1|1|YES|
|5721867b|1|1|YES|
|12b780c3|1|1|YES|
|fefd0191|1|1|YES|
|d637d48d|1|1|YES|
|53dd53b8|1|1|YES|
|af1a8ca8|1|1|YES|
|9570b9da|1|1|YES|
|f5560a1f|1|1|YES|
|0f161a4a|1|1|YES|

## 3. Bảng Rolling Fold (đọc từ `compaction-metrics.json`)

- workers CÓ artifact: 11 / 11 · allWorkersHaveMetrics=true
- MISSING (có trip!) ⇒ FAIL-LOUD thật: (none)
- N/A (0 trip ⇒ không compaction — ĐÚNG, không phải lỗi): (none)
- TỔNG: compactionLlmCalls=11 · compactionFoldPasses=0 · totalCompactionMs=340076
- FOLD BỊ REJECT (ratio guard ⇒ trip mang heuristic digest, KHÔNG phải lỗi): 0
- NGUỒN digest (HM4): llmOk=11 · fallback(heuristic)=0
- TỈ LỆ digest do LLM viết: 1.00 (11/11 trips)
- COUNTER digest THIẾU trong artifact (run TRƯỚC 6.2.1 ⇒ KHÔNG phải 0): (none) · worker KHÔNG có artifact: (none)
- MAX/worker: totalCompactionMs=54177 · worker vượt ngưỡng 10000ms: 0d9386d2, a65147e5, 5721867b, 12b780c3, fefd0191, d637d48d, 53dd53b8, af1a8ca8, 9570b9da, f5560a1f, 0f161a4a

|tab8|artifacts|foldPasses|foldFailed|llmCalls|totalMs|trips|llmOk/fallback|
|---|---|---|---|---|---|---|---|
|0d9386d2|OK|0|OK|1|19824|1|1/0|
|a65147e5|OK|0|OK|1|54177|1|1/0|
|5721867b|OK|0|OK|1|36460|1|1/0|
|12b780c3|OK|0|OK|1|27691|1|1/0|
|fefd0191|OK|0|OK|1|30065|1|1/0|
|d637d48d|OK|0|OK|1|32034|1|1/0|
|53dd53b8|OK|0|OK|1|35879|1|1/0|
|af1a8ca8|OK|0|OK|1|18489|1|1/0|
|9570b9da|OK|0|OK|1|38067|1|1/0|
|f5560a1f|OK|0|OK|1|26983|1|1/0|
|0f161a4a|OK|0|OK|1|20407|1|1/0|
