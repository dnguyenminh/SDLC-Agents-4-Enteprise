# SA4E-445 — Vòng 6.2 compaction measurement — tag `preuat-qwen16k-r10`

- Generated: 2026-12-08T05:31:19.951Z · manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r10.entry.json` · coordTabId: `7b523d69-efcb-4c15-8979-a06fbb640369`
- Coordinator resolver: `caller-tab-id` · run: hardViolations=null · recommendation=null
- Fold latency budget: 10000 ms / worker

## 1. Bảng 1:1 trip ↔ event `context-compaction`

- workers=16 · trips=14 · events(cặp)=0 · start=0 · end=0 · tỷ lệ 1:1 (events) = 0%
- tripsSource: 'artifact' = bộ đếm do code đang chạy tạo ra (AUTHORITATIVE); 'proxy' = max(evidence, stops) (có thể thổi phồng)
- verdictBlocks = trips ↔ số BLOCK digest đã tới model (proxy trên đĩa của một publication)

|tab8|transcript|trips(evidence)|trips(stops)|trips|tripsSource|events|eventsStarted|eventsEnded|verdict(events)|verdict(blocks)|note|
|---|---|---|---|---|---|---|---|---|---|---|---|
|782b25ca|2026-12-08T05-00-22-648Z_01a25406-34f8-77e6-9057-5fe6e216ac42.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|7d1b8026|2026-12-08T05-00-22-634Z_01a25406-34ea-77e6-9057-5fe494d0d736.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|4a5197e5|2026-12-08T05-02-29-953Z_01a25408-2641-77e6-9057-5fe9f37de567.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|b9dac5c0|2026-12-08T05-03-19-311Z_01a25408-e70f-77e6-9057-5feacee8c018.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|8981df0c|2026-12-08T05-05-18-030Z_01a2540a-b6ce-77e6-9057-5fed9795f97c.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|1f712ddb|2026-12-08T05-05-57-680Z_01a2540b-51b0-77e6-9057-5fefdf54c1be.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|719d1cce|2026-12-08T05-10-23-092Z_01a2540f-5e74-77e6-9057-5ff02108e452.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|119196f3|2026-12-08T05-10-35-542Z_01a2540f-8f16-77e6-9057-5ff3ebde0ec1.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|0c20c6b6|2026-12-08T05-14-13-849Z_01a25412-e3d9-77e6-9057-5ff6f51f17c1.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|40a0161a|2026-12-08T05-14-13-834Z_01a25412-e3ca-77e6-9057-5ff49df16b8d.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|c1fd6d40|2026-12-08T05-17-39-495Z_01a25416-0727-77e6-9057-5ff8cb393dc9.jsonl|1|0|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|a12869ad|2026-12-08T05-18-22-051Z_01a25416-ad63-77e6-9057-5ffbdc9dab0c.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|8c95f76f|2026-12-08T05-22-13-470Z_01a2541a-355e-77e6-9057-5ffde2c79a1d.jsonl|0|0|0|proxy|0|0|0|n/a|EXTRA|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking · runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|
|af1c7f37|n/a|0|0|0|proxy|0|0|0|n/a|n/a|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|69dd65fd|n/a|1|0|1|artifact|0|0|0|MISSING|MISSING||
|2be21edc|2026-12-08T05-27-27-119Z_01a2541e-fe8e-77e6-9057-600306023ccd.jsonl|0|1|1|artifact|0|0|0|MISSING|1:1 OK|runtime KHÔNG ghi event `context-compaction` vào transcript (bus → webview) ⇒ verdict dựa trên BLOCK|

## 2. Digest thực sự được inject

- workers có digest: 14 / 16 · tổng digest inject: 14

|tab8|trips|digestInjected|có digest?|
|---|---|---|---|
|782b25ca|1|1|YES|
|7d1b8026|1|1|YES|
|4a5197e5|1|1|YES|
|b9dac5c0|1|1|YES|
|8981df0c|1|1|YES|
|1f712ddb|1|1|YES|
|719d1cce|1|1|YES|
|119196f3|1|1|YES|
|0c20c6b6|1|1|YES|
|40a0161a|1|1|YES|
|c1fd6d40|1|1|YES|
|a12869ad|1|1|YES|
|8c95f76f|0|1|YES|
|af1c7f37|0|0|NO|
|69dd65fd|1|0|NO|
|2be21edc|1|1|YES|

## 3. Bảng Rolling Fold (đọc từ `compaction-metrics.json`)

- workers CÓ artifact: 14 / 16 · allWorkersHaveMetrics=false
- MISSING (có trip!) ⇒ FAIL-LOUD thật: (none)
- N/A (0 trip ⇒ không compaction — ĐÚNG, không phải lỗi): 8c95f76f, af1c7f37
- TỔNG: compactionLlmCalls=14 · compactionFoldPasses=0 · totalCompactionMs=238022
- FOLD BỊ REJECT (ratio guard ⇒ trip mang heuristic digest, KHÔNG phải lỗi): 0
- MAX/worker: totalCompactionMs=20016 · worker vượt ngưỡng 10000ms: 782b25ca, 7d1b8026, 4a5197e5, b9dac5c0, 8981df0c, 1f712ddb, 719d1cce, 119196f3, 0c20c6b6, 40a0161a, c1fd6d40, a12869ad

|tab8|artifacts|foldPasses|foldFailed|llmCalls|totalMs|trips|
|---|---|---|---|---|---|---|
|782b25ca|OK|0|OK|1|20016|1|
|7d1b8026|OK|0|OK|1|20013|1|
|4a5197e5|OK|0|OK|1|20010|1|
|b9dac5c0|OK|0|OK|1|11463|1|
|8981df0c|OK|0|OK|1|20002|1|
|1f712ddb|OK|0|OK|1|20000|1|
|719d1cce|OK|0|OK|1|20012|1|
|119196f3|OK|0|OK|1|20005|1|
|0c20c6b6|OK|0|OK|1|14430|1|
|40a0161a|OK|0|OK|1|20008|1|
|c1fd6d40|OK|0|OK|1|17049|1|
|a12869ad|OK|0|OK|1|17695|1|
|8c95f76f|N/A (0 trip)|KHÔNG CÓ artifact|N/A|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
|af1c7f37|N/A (0 trip)|KHÔNG CÓ artifact|N/A|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
|69dd65fd|OK|0|OK|1|7397|1|
|2be21edc|OK|0|OK|1|9922|1|
