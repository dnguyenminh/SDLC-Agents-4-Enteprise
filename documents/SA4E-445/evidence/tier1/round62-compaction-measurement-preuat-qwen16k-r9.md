# SA4E-445 — Vòng 6.2 compaction measurement — tag `preuat-qwen16k-r9`

- Generated: 2026-12-08T02:18:22.445Z · manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r9.entry.json` · coordTabId: `ec855414-cc8d-4814-9038-b8902c8d80b8`
- Coordinator resolver: `auto-delegation-in-run-window` · run: hardViolations=0 · recommendation=PROGRESS
- Fold latency budget: 10000 ms / worker

## 1. Bảng 1:1 trip ↔ event `context-compaction`

- workers=9 · trips=8 · events(cặp)=0 · start=0 · end=0 · tỷ lệ 1:1 (events) = 0%
- tripsSource: 'artifact' = bộ đếm do code đang chạy tạo ra (AUTHORITATIVE); 'proxy' = max(evidence, stops) (có thể thổi phồng)
- verdictBlocks = trips ↔ số BLOCK digest đã tới model (proxy trên đĩa của một publication)

|tab8|transcript|trips(evidence)|trips(stops)|trips|tripsSource|events|eventsStarted|eventsEnded|verdict(events)|verdict(blocks)|note|
|---|---|---|---|---|---|---|---|---|---|---|---|
|effc59c2|2026-12-07T20-28-31-770Z_01a25231-989a-73ce-a0be-78e9c58fc6e8.jsonl|0|1|1|proxy|0|0|0|MISSING|MISSING|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|a7cf90ea|2026-12-07T20-28-31-788Z_01a25231-98ac-73ce-a0be-78eb03147577.jsonl|0|1|1|proxy|0|0|0|MISSING|MISSING|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|24980a55|2026-12-07T20-31-04-717Z_01a25233-ee0d-73ce-a0be-78ed6e6dafdb.jsonl|1|0|1|proxy|0|0|0|MISSING|MISSING|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|b53f7c6b|2026-12-07T20-31-53-792Z_01a25234-adc0-73ce-a0be-78efe541a9b9.jsonl|0|1|1|proxy|0|0|0|MISSING|MISSING|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|01d45a4c|2026-12-07T20-33-56-851Z_01a25236-8e73-73ce-a0be-78f03ff95a02.jsonl|0|0|0|proxy|0|0|0|n/a|n/a|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|bc91bb46|2026-12-07T20-34-39-035Z_01a25237-333b-73ce-a0be-78f21380e8ac.jsonl|0|1|1|proxy|0|0|0|MISSING|MISSING|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|86b1fa41|2026-12-07T20-36-42-041Z_01a25239-13b8-73ce-a0be-78f5df87562d.jsonl|1|0|1|proxy|0|0|0|MISSING|MISSING|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|1998a515|2026-12-07T20-37-39-782Z_01a25239-f546-73ce-a0be-78f709b0b37e.jsonl|0|1|1|proxy|0|0|0|MISSING|MISSING|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|
|c82439f2|2026-12-07T20-39-53-689Z_01a2523c-0059-73ce-a0be-78f9b7dd7a44.jsonl|0|1|1|proxy|0|0|0|MISSING|MISSING|trips = PROXY (không có artifact) — có thể thổi phồng vì turn bị cắt không có thinking|

## 2. Digest thực sự được inject

- workers có digest: 0 / 9 · tổng digest inject: 0

|tab8|trips|digestInjected|có digest?|
|---|---|---|---|
|effc59c2|1|0|NO|
|a7cf90ea|1|0|NO|
|24980a55|1|0|NO|
|b53f7c6b|1|0|NO|
|01d45a4c|0|0|NO|
|bc91bb46|1|0|NO|
|86b1fa41|1|0|NO|
|1998a515|1|0|NO|
|c82439f2|1|0|NO|

## 3. Bảng Rolling Fold (đọc từ `compaction-metrics.json`)

- workers CÓ artifact: 0 / 9 · allWorkersHaveMetrics=false
- MISSING (có trip!) ⇒ FAIL-LOUD thật: effc59c2, a7cf90ea, 24980a55, b53f7c6b, bc91bb46, 86b1fa41, 1998a515, c82439f2
- N/A (0 trip ⇒ không compaction — ĐÚNG, không phải lỗi): 01d45a4c
- TỔNG: compactionLlmCalls=KHÔNG CÓ artifact · compactionFoldPasses=KHÔNG CÓ artifact · totalCompactionMs=KHÔNG CÓ artifact
- MAX/worker: totalCompactionMs=KHÔNG CÓ artifact · worker vượt ngưỡng 10000ms: KHÔNG CÓ artifact

|tab8|artifacts|foldPasses|llmCalls|totalMs|trips|
|---|---|---|---|---|---|
|effc59c2|MISSING (có trip!)|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
|a7cf90ea|MISSING (có trip!)|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
|24980a55|MISSING (có trip!)|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
|b53f7c6b|MISSING (có trip!)|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
|01d45a4c|N/A (0 trip)|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
|bc91bb46|MISSING (có trip!)|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
|86b1fa41|MISSING (có trip!)|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
|1998a515|MISSING (có trip!)|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
|c82439f2|MISSING (có trip!)|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|KHÔNG CÓ artifact|
