# SA4E-445 — Vòng 6.2 compaction measurement — tag `preuat-qwen16k-r15`

- Generated: 2026-12-09T20:06:54.352Z · manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r15.entry.json` · coordTabId: `d9487b76-e141-4533-8f3b-de18b25fbc24`
- Coordinator resolver: `auto-delegation-in-run-window` · run: hardViolations=1 · recommendation=ROLLBACK
- Fold latency budget: 10000 ms / worker

## 1. Bảng 1:1 trip ↔ event `context-compaction`

- workers=11 · trips=9 · events(cặp)=0 · start=0 · end=0 · tỷ lệ 1:1 (events) = 0%
- tripsSource: 'artifact' = bộ đếm do code đang chạy tạo ra (AUTHORITATIVE); 'proxy' = max(evidence, stops) (có thể thổi phồng)
- verdictBlocks = trips ↔ số BLOCK digest đã tới model (proxy trên đĩa của một publication)

|tab8|transcript|trips(evidence)|trips(stops)|trips|tripsSource|events|eventsStarted|eventsEnded|verdict(events)|verdict(blocks)|note|
|---|---|---|---|---|---|---|---|---|---|---|---|
|0c76ce46|2026-12-09T19-31-04-993Z_01a25c49-b8a1-7525-a5cd-a936b74f5721.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|3899918b|2026-12-09T19-31-04-987Z_01a25c49-b89b-7525-a5cd-a934cd25ef8e.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|4440080a|2026-12-09T19-32-57-620Z_01a25c4b-7094-7525-a5cd-a939936678af.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|fb9dfe90|2026-12-09T19-33-42-044Z_01a25c4c-1e1c-7525-a5cd-a93b496ec0f2.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|f82387e0|2026-12-09T19-35-46-186Z_01a25c4e-030a-7525-a5cd-a93c39cc3190.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|fa22b290|2026-12-09T19-37-05-444Z_01a25c4f-38a4-7525-a5cd-a93e889e2c70.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|00df4610|2026-12-09T19-39-12-730Z_01a25c51-29d9-7525-a5cd-a9406f9a3b2f.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|80acbad9|2026-12-09T19-40-25-995Z_01a25c52-480b-7525-a5cd-a9429f6f5eea.jsonl|0|0|0|proxy|0|0|0|n/a|n/a|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|403845cc|2026-12-09T19-43-00-976Z_01a25c54-a570-7525-a5cd-a944e1244686.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|6b4c6368|2026-12-09T19-43-01-070Z_01a25c54-a5ce-7525-a5cd-a947848b7899.jsonl|0|0|0|proxy|0|0|0|n/a|n/a|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|f8a9d23b|2026-12-09T19-45-12-612Z_01a25c56-a7a4-7525-a5cd-a9484cf41b83.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|

## 2. Digest thực sự được inject

- workers có digest: 9 / 11 · tổng digest inject: 9

|tab8|trips|digestInjected|có digest?|
|---|---|---|---|
|0c76ce46|1|1|YES|
|3899918b|1|1|YES|
|4440080a|1|1|YES|
|fb9dfe90|1|1|YES|
|f82387e0|1|1|YES|
|fa22b290|1|1|YES|
|00df4610|1|1|YES|
|80acbad9|0|0|NO|
|403845cc|1|1|YES|
|6b4c6368|0|0|NO|
|f8a9d23b|1|1|YES|

## 3. Bảng Rolling Fold (đọc từ `compaction-metrics.json`)

- workers CÓ artifact: 9 / 11 · allWorkersHaveMetrics=false
- MISSING (có trip!) ⇒ FAIL-LOUD thật: (none)
- N/A (0 trip ⇒ không compaction — ĐÚNG, không phải lỗi): 80acbad9, 6b4c6368
- TỔNG: compactionLlmCalls=9 · compactionFoldPasses=0 · totalCompactionMs=300366
- FOLD BỊ REJECT (ratio guard ⇒ trip mang heuristic digest, KHÔNG phải lỗi): 0
- NGUỒN digest (HM4): llmOk=9 · fallback(heuristic)=0
- TỈ LỆ digest do LLM viết: 1.00 (9/9 trips)
- COUNTER digest THIẾU trong artifact (run TRƯỚC 6.2.1 ⇒ KHÔNG phải 0): (none) · worker KHÔNG có artifact: 80acbad9, 6b4c6368
- MAX/worker: totalCompactionMs=51981 · worker vượt ngưỡng 10000ms: 0c76ce46, 3899918b, 4440080a, fb9dfe90, f82387e0, fa22b290, 00df4610, 403845cc, f8a9d23b

|tab8|artifacts|foldPasses|foldFailed|llmCalls|totalMs|trips|llmOk/fallback|
|---|---|---|---|---|---|---|---|
|0c76ce46|OK|0|OK|1|51981|1|1/0|
|3899918b|OK|0|OK|1|17632|1|1/0|
|4440080a|OK|0|OK|1|28978|1|1/0|
|fb9dfe90|OK|0|OK|1|46801|1|1/0|
|f82387e0|OK|0|OK|1|39495|1|1/0|
|fa22b290|OK|0|OK|1|33608|1|1/0|
|00df4610|OK|0|OK|1|43753|1|1/0|
|80acbad9|N/A (0 trip)|KHÔNG CÓ artifact|N/A|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|N/A|
|403845cc|OK|0|OK|1|19071|1|1/0|
|6b4c6368|N/A (0 trip)|KHÔNG CÓ artifact|N/A|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|N/A|
|f8a9d23b|OK|0|OK|1|19047|1|1/0|
