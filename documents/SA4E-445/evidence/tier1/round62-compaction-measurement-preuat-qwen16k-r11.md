# SA4E-445 — Vòng 6.2 compaction measurement — tag `preuat-qwen16k-r11`

- Generated: 2026-12-08T20:39:28.086Z · manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r11.entry.json` · coordTabId: `1e01f7f5-3646-4a63-a5e9-95b388b1ebfc`
- Coordinator resolver: `auto-delegation-in-run-window` · run: hardViolations=0 · recommendation=CONVERGED
- Fold latency budget: 10000 ms / worker

## 1. Bảng 1:1 trip ↔ event `context-compaction`

- workers=12 · trips=10 · events(cặp)=0 · start=0 · end=0 · tỷ lệ 1:1 (events) = 0%
- tripsSource: 'artifact' = bộ đếm do code đang chạy tạo ra (AUTHORITATIVE); 'proxy' = max(evidence, stops) (có thể thổi phồng)
- verdictBlocks = trips ↔ số BLOCK digest đã tới model (proxy trên đĩa của một publication)

|tab8|transcript|trips(evidence)|trips(stops)|trips|tripsSource|events|eventsStarted|eventsEnded|verdict(events)|verdict(blocks)|note|
|---|---|---|---|---|---|---|---|---|---|---|---|
|39553f78|2026-12-08T05-51-04-458Z_01a25434-9f0a-7645-96cc-ad0528a7ddef.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|f83a8952|2026-12-08T05-51-04-444Z_01a25434-9efc-7645-96cc-ad02b00efb73.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|472adde3|2026-12-08T05-55-28-196Z_01a25438-a544-7645-96cc-ad0731f65ec2.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|7698246f|2026-12-08T05-55-35-909Z_01a25438-c364-7645-96cc-ad098ba11565.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|17114f2c|2026-12-08T05-59-20-819Z_01a2543c-31f3-7645-96cc-ad0bc1ffb0f9.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|83bba106|2026-12-08T05-59-25-236Z_01a2543c-4334-7645-96cc-ad0c8a7d80aa.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|c14cd339|2026-12-08T06-02-22-756Z_01a2543e-f8a4-7645-96cc-ad0e79d13af0.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|7a120027|2026-12-08T06-02-57-125Z_01a2543f-7ee5-7645-96cc-ad11cb2383b8.jsonl|0|0|0|proxy|0|0|0|n/a|n/a|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|f0eb8e20|2026-12-08T06-06-32-295Z_01a25442-c766-7645-96cc-ad121565340c.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|98868078|2026-12-08T06-06-32-313Z_01a25442-c779-7645-96cc-ad1460e51788.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|74f42bf4|2026-12-08T06-08-53-906Z_01a25444-f092-7645-96cc-ad1683f09872.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|e3ebbe45|n/a|0|0|0|proxy|0|0|0|n/a|n/a|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|

## 2. Digest thực sự được inject

- workers có digest: 10 / 12 · tổng digest inject: 10

|tab8|trips|digestInjected|có digest?|
|---|---|---|---|
|39553f78|1|1|YES|
|f83a8952|1|1|YES|
|472adde3|1|1|YES|
|7698246f|1|1|YES|
|17114f2c|1|1|YES|
|83bba106|1|1|YES|
|c14cd339|1|1|YES|
|7a120027|0|0|NO|
|f0eb8e20|1|1|YES|
|98868078|1|1|YES|
|74f42bf4|1|1|YES|
|e3ebbe45|0|0|NO|

## 3. Bảng Rolling Fold (đọc từ `compaction-metrics.json`)

- workers CÓ artifact: 10 / 12 · allWorkersHaveMetrics=false
- MISSING (có trip!) ⇒ FAIL-LOUD thật: (none)
- N/A (0 trip ⇒ không compaction — ĐÚNG, không phải lỗi): 7a120027, e3ebbe45
- TỔNG: compactionLlmCalls=10 · compactionFoldPasses=0 · totalCompactionMs=180600
- FOLD BỊ REJECT (ratio guard ⇒ trip mang heuristic digest, KHÔNG phải lỗi): 0
- NGUỒN digest (HM4): llmOk=MISSING · fallback(heuristic)=MISSING
- TỈ LỆ digest do LLM viết: MISSING (counter không đủ ⇒ KHÔNG giả định 0)
- COUNTER digest THIẾU trong artifact (run TRƯỚC 6.2.1 ⇒ KHÔNG phải 0): 39553f78, f83a8952, 472adde3, 7698246f, 17114f2c, 83bba106, c14cd339, f0eb8e20, 98868078, 74f42bf4 · worker KHÔNG có artifact: 7a120027, e3ebbe45
- MAX/worker: totalCompactionMs=20018 · worker vượt ngưỡng 10000ms: 39553f78, f83a8952, 472adde3, 7698246f, 17114f2c, 83bba106, c14cd339, f0eb8e20, 98868078, 74f42bf4

|tab8|artifacts|foldPasses|foldFailed|llmCalls|totalMs|trips|llmOk/fallback|
|---|---|---|---|---|---|---|---|
|39553f78|OK|0|OK|1|15812|1|MISSING/MISSING|
|f83a8952|OK|0|OK|1|20018|1|MISSING/MISSING|
|472adde3|OK|0|OK|1|20012|1|MISSING/MISSING|
|7698246f|OK|0|OK|1|13677|1|MISSING/MISSING|
|17114f2c|OK|0|OK|1|20008|1|MISSING/MISSING|
|83bba106|OK|0|OK|1|20008|1|MISSING/MISSING|
|c14cd339|OK|0|OK|1|19328|1|MISSING/MISSING|
|7a120027|N/A (0 trip)|KHÔNG CÓ artifact|N/A|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|N/A|
|f0eb8e20|OK|0|OK|1|20003|1|MISSING/MISSING|
|98868078|OK|0|OK|1|20017|1|MISSING/MISSING|
|74f42bf4|OK|0|OK|1|11717|1|MISSING/MISSING|
|e3ebbe45|N/A (0 trip)|KHÔNG CÓ artifact|N/A|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|N/A|
