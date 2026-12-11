# SA4E-445 — Vòng 6.2 compaction measurement — tag `preuat-qwen16k-r17`

- Generated: 2026-12-11T03:21:48.348Z · manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r17.entry.json` · coordTabId: `1dc63620-37ae-4a3f-b010-162815009d19`
- Coordinator resolver: `auto-delegation-in-run-window` · run: hardViolations=1 · recommendation=ROLLBACK
- Fold latency budget: 10000 ms / worker

## 1. Bảng 1:1 trip ↔ event `context-compaction`

- workers=10 · trips=10 · events(cặp)=0 · start=0 · end=0 · tỷ lệ 1:1 (events) = 0%
- tripsSource: 'artifact' = bộ đếm do code đang chạy tạo ra (AUTHORITATIVE); 'proxy' = max(evidence, stops) (có thể thổi phồng)
- verdictBlocks = trips ↔ số BLOCK digest đã tới model (proxy trên đĩa của một publication)

|tab8|transcript|trips(evidence)|trips(stops)|trips|tripsSource|events|eventsStarted|eventsEnded|verdict(events)|verdict(blocks)|note|
|---|---|---|---|---|---|---|---|---|---|---|---|
|5210b8e1|2026-12-11T02-29-09-302Z_01a262ee-d636-713c-9951-c4bfa2401686.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|bcc7220b|2026-12-11T02-29-09-294Z_01a262ee-d62e-713c-9951-c4bd0082b965.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|92d87255|2026-12-11T02-32-17-824Z_01a262f1-b6a0-713c-9951-c4c148ebc160.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|a55aa9c6|2026-12-11T02-33-06-555Z_01a262f2-74fb-713c-9951-c4c3cf13880e.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|a292f50d|2026-12-11T02-35-48-948Z_01a262f4-ef53-713c-9951-c4c5ca62821e.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|31bba39f|2026-12-11T02-36-40-504Z_01a262f5-b8b8-713c-9951-c4c7b638f39f.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|b48c1bd7|2026-12-11T02-40-42-298Z_01a262f9-693a-713c-9951-c4c92d3e13c4.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|ffc235e9|2026-12-11T02-41-08-221Z_01a262f9-ce7c-713c-9951-c4cb2cd812e1.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|12a12359|2026-12-11T02-45-23-063Z_01a262fd-b1f7-713c-9951-c4cc2297e5cb.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|1c71d2fb|2026-12-11T02-45-23-089Z_01a262fd-b211-713c-9951-c4cef5b4cfb0.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|

## 2. Digest thực sự được inject

- workers có digest: 10 / 10 · tổng digest inject: 10

|tab8|trips|digestInjected|có digest?|
|---|---|---|---|
|5210b8e1|1|1|YES|
|bcc7220b|1|1|YES|
|92d87255|1|1|YES|
|a55aa9c6|1|1|YES|
|a292f50d|1|1|YES|
|31bba39f|1|1|YES|
|b48c1bd7|1|1|YES|
|ffc235e9|1|1|YES|
|12a12359|1|1|YES|
|1c71d2fb|1|1|YES|

## 3. Bảng Rolling Fold (đọc từ `compaction-metrics.json`)

- workers CÓ artifact: 10 / 10 · allWorkersHaveMetrics=true
- MISSING (có trip!) ⇒ FAIL-LOUD thật: (none)
- N/A (0 trip ⇒ không compaction — ĐÚNG, không phải lỗi): (none)
- TỔNG: compactionLlmCalls=10 · compactionFoldPasses=0 · totalCompactionMs=418712
- FOLD BỊ REJECT (ratio guard ⇒ trip mang heuristic digest, KHÔNG phải lỗi): 0
- NGUỒN digest (HM4): llmOk=9 · fallback(heuristic)=1
- TỈ LỆ digest do LLM viết: 0.90 (9/10 trips)
- COUNTER digest THIẾU trong artifact (run TRƯỚC 6.2.1 ⇒ KHÔNG phải 0): (none) · worker KHÔNG có artifact: (none)
- MAX/worker: totalCompactionMs=69135 · worker vượt ngưỡng 10000ms: 5210b8e1, bcc7220b, 92d87255, a55aa9c6, a292f50d, 31bba39f, b48c1bd7, ffc235e9, 12a12359, 1c71d2fb

|tab8|artifacts|foldPasses|foldFailed|llmCalls|totalMs|trips|llmOk/fallback|
|---|---|---|---|---|---|---|---|
|5210b8e1|OK|0|OK|1|30599|1|0/1|
|bcc7220b|OK|0|OK|1|46361|1|1/0|
|92d87255|OK|0|OK|1|22826|1|1/0|
|a55aa9c6|OK|0|OK|1|69135|1|1/0|
|a292f50d|OK|0|OK|1|46028|1|1/0|
|31bba39f|OK|0|OK|1|45456|1|1/0|
|b48c1bd7|OK|0|OK|1|23572|1|1/0|
|ffc235e9|OK|0|OK|1|40746|1|1/0|
|12a12359|OK|0|OK|1|63447|1|1/0|
|1c71d2fb|OK|0|OK|1|30542|1|1/0|
