# SA4E-445 — Vòng 6.2 compaction measurement — tag `preuat-qwen16k-r12`

- Generated: 2026-12-08T20:38:53.904Z · manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r12.entry.json` · coordTabId: `ff90ce18-f3ad-479e-80de-0f61ba580c28`
- Coordinator resolver: `auto-delegation-in-run-window` · run: hardViolations=0 · recommendation=PROGRESS
- Fold latency budget: 10000 ms / worker

## 1. Bảng 1:1 trip ↔ event `context-compaction`

- workers=12 · trips=12 · events(cặp)=0 · start=0 · end=0 · tỷ lệ 1:1 (events) = 0%
- tripsSource: 'artifact' = bộ đếm do code đang chạy tạo ra (AUTHORITATIVE); 'proxy' = max(evidence, stops) (có thể thổi phồng)
- verdictBlocks = trips ↔ số BLOCK digest đã tới model (proxy trên đĩa của một publication)

|tab8|transcript|trips(evidence)|trips(stops)|trips|tripsSource|events|eventsStarted|eventsEnded|verdict(events)|verdict(blocks)|note|
|---|---|---|---|---|---|---|---|---|---|---|---|
|fdb090a7|2026-12-08T19-40-50-641Z_01a2572c-4c51-7543-97fa-4518e8375f3b.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|0a13cd7c|2026-12-08T19-40-50-626Z_01a2572c-4c41-7543-97fa-4516a61d3b55.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|97d08718|2026-12-08T19-43-36-938Z_01a2572e-d5ea-7543-97fa-451ac35e0f61.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|821a08a5|2026-12-08T19-43-57-697Z_01a2572f-2701-7543-97fa-451cf680f3fe.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|33213d50|2026-12-08T19-46-18-741Z_01a25731-4df5-7543-97fa-451f5fad53bc.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|ee1bf18e|2026-12-08T19-47-05-300Z_01a25732-03d4-7543-97fa-45206a4daee9.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|cde732f2|2026-12-08T19-49-55-179Z_01a25734-9b6b-7543-97fa-4523ecbcd57f.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|d926112d|2026-12-08T19-50-19-211Z_01a25734-f94b-7543-97fa-45257824b836.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|f3ebc638|2026-12-08T19-52-59-099Z_01a25737-69db-7543-97fa-452809f8a9c3.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|3b191da0|2026-12-08T19-52-59-087Z_01a25737-69cf-7543-97fa-452784f4f011.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|1ef94f7d|2026-12-08T19-56-42-040Z_01a2573a-d0b8-7543-97fa-452ac420de83.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|24689148|2026-12-08T19-56-48-164Z_01a2573a-e8a4-7543-97fa-452d3706472c.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|

## 2. Digest thực sự được inject

- workers có digest: 12 / 12 · tổng digest inject: 12

|tab8|trips|digestInjected|có digest?|
|---|---|---|---|
|fdb090a7|1|1|YES|
|0a13cd7c|1|1|YES|
|97d08718|1|1|YES|
|821a08a5|1|1|YES|
|33213d50|1|1|YES|
|ee1bf18e|1|1|YES|
|cde732f2|1|1|YES|
|d926112d|1|1|YES|
|f3ebc638|1|1|YES|
|3b191da0|1|1|YES|
|1ef94f7d|1|1|YES|
|24689148|1|1|YES|

## 3. Bảng Rolling Fold (đọc từ `compaction-metrics.json`)

- workers CÓ artifact: 12 / 12 · allWorkersHaveMetrics=true
- MISSING (có trip!) ⇒ FAIL-LOUD thật: (none)
- N/A (0 trip ⇒ không compaction — ĐÚNG, không phải lỗi): (none)
- TỔNG: compactionLlmCalls=12 · compactionFoldPasses=0 · totalCompactionMs=270963
- FOLD BỊ REJECT (ratio guard ⇒ trip mang heuristic digest, KHÔNG phải lỗi): 0
- NGUỒN digest (HM4): llmOk=12 · fallback(heuristic)=0
- TỈ LỆ digest do LLM viết: 1.00 (12/12 trips)
- COUNTER digest THIẾU trong artifact (run TRƯỚC 6.2.1 ⇒ KHÔNG phải 0): (none) · worker KHÔNG có artifact: (none)
- MAX/worker: totalCompactionMs=34355 · worker vượt ngưỡng 10000ms: fdb090a7, 0a13cd7c, 97d08718, 821a08a5, 33213d50, ee1bf18e, cde732f2, d926112d, f3ebc638, 3b191da0, 1ef94f7d, 24689148

|tab8|artifacts|foldPasses|foldFailed|llmCalls|totalMs|trips|llmOk/fallback|
|---|---|---|---|---|---|---|---|
|fdb090a7|OK|0|OK|1|21135|1|1/0|
|0a13cd7c|OK|0|OK|1|34355|1|1/0|
|97d08718|OK|0|OK|1|19514|1|1/0|
|821a08a5|OK|0|OK|1|22101|1|1/0|
|33213d50|OK|0|OK|1|24632|1|1/0|
|ee1bf18e|OK|0|OK|1|29438|1|1/0|
|cde732f2|OK|0|OK|1|14379|1|1/0|
|d926112d|OK|0|OK|1|12662|1|1/0|
|f3ebc638|OK|0|OK|1|13972|1|1/0|
|3b191da0|OK|0|OK|1|28166|1|1/0|
|1ef94f7d|OK|0|OK|1|26060|1|1/0|
|24689148|OK|0|OK|1|24549|1|1/0|
