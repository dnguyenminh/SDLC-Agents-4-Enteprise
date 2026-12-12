# SA4E-445 — Worker stats (Tier-2) — tag `preuat-qwen16k-r7`

- Generated: 2026-12-07T18:50:15.278Z · Manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r7.entry.json` · coordTabId: `9a3bff3a-8e15-40e7-b24b-c4fb0cc510ae`
- Window: 2026-12-07T18:30:52.701Z → 2026-12-07T18:49:30.328Z · resolver: `caller-tab-id`
- Coordinator transcript: `2026-12-07T18-31-14-610Z_01a251c6-37b1-7408-8542-d2ee2497dbd6.jsonl`

## Coordinator

|metric|value|
|---|---|
|staticTotalChars|2785|
|preambleChars|318|
|addendumChars|1258|
|projectContextChars|1155|
|maxIn|3572|
|maxCacheRead|5562|
|finalTextChars|7405|
|thinkingCharsTotal|4002|
|stopReasons|aborted,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,stop|

## Workers

|tabId|transcript|toolCalls|naturalFinish|lastStop|workingStop|forcedTurn|guardAbort|dupRead|epem|xmlToolCall|xmlRescued|maxIn|maxCacheRead|finalText|incomplete|
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
|addeb0cb|2026-12-07T18-31-50-882Z_01a251c6-c562-7408-8542-d2f1d2925415.jsonl|3|true|stop|aborted|true|0|0|0|0|false|4117|0|2546|false|
|4110ae60|2026-12-07T18-31-50-901Z_01a251c6-c575-7408-8542-d2f29a694084.jsonl|9|true|stop|aborted|true|0|1|0|0|false|6793|6594|513|false|
|01b2ad2e|2026-12-07T18-34-28-180Z_01a251c9-2bd4-7408-8542-d2f56a994d2e.jsonl|7|true|stop|aborted|true|0|1|0|0|false|6844|3035|1264|false|
|90c48520|2026-12-07T18-34-44-297Z_01a251c9-6ac8-7408-8542-d2f69f76363d.jsonl|14|true|stop|aborted|true|0|0|0|0|false|5690|7019|1423|false|
|ac696eef|2026-12-07T18-37-04-749Z_01a251cb-8f6d-7408-8542-d2f82487a747.jsonl|10|true|stop|aborted|true|0|0|0|0|false|7742|5188|2515|false|
|82ee7d2e|2026-12-07T18-37-34-954Z_01a251cc-056a-7408-8542-d2fa323ce92f.jsonl|6|true|stop|error|true|0|0|0|1|true|6599|6962|2416|false|
|a8f93e5a|2026-12-07T18-40-22-554Z_01a251ce-941a-7408-8542-d2fd536104a2.jsonl|15|true|stop|error|true|0|0|0|0|false|7794|3068|1025|false|
|bf77de6e|2026-12-07T18-41-00-993Z_01a251cf-2a41-7408-8542-d2fe20a2976a.jsonl|11|true|stop|error|true|0|1|0|0|false|7606|3056|1017|false|
|ae4fef03|2026-12-07T18-43-08-851Z_01a251d1-1db3-7408-8542-d300aa659815.jsonl|8|true|stop|aborted|true|0|0|0|0|false|4493|3680|1292|false|
||2026-12-07T18-43-08-881Z_01a251d1-1dd1-7408-8542-d30383ed412a.jsonl|10|true|stop|error|true|0|0|0|0|false|7252|6749|976|false|

## Totals

- workerCount: 10 (manifest workerCount=10, naturalFinish=10, workingNaturalFinish=0, forcedTurn=10)
- guardAbortCount: 0 · dupReadTotal: 3 · epemTotal: 0
- xmlRepairTriggeredCount: 1 · xmlRepairRescuedCount: 1 · incompleteSynthesisCount: 0
- coordinator static: staticTotalChars=2785 · preambleChars=318 · addendumChars=1258 · projectContextChars=1155
- coordinator usage: maxIn=3572 · maxCacheRead=5562 · maxInAll=7794 · maxCacheReadAll=7019
