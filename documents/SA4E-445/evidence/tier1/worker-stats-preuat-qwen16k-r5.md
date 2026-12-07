# SA4E-445 — Worker stats (Tier-2) — tag `preuat-qwen16k-r5`

- Generated: 2026-12-07T12:52:35.736Z · Manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r5.entry.json` · coordTabId: `2668b6cb-3626-494d-8a29-0f6cf3268fd2`
- Window: 2026-12-07T11:16:16.340Z → 2026-12-07T11:35:32.589Z · resolver: `auto-delegation-in-run-window`
- Coordinator transcript: `2026-12-07T11-16-18-101Z_01a25038-0434-72b2-88bc-6c043ef93307.jsonl`

## Coordinator

|metric|value|
|---|---|
|staticTotalChars|2785|
|preambleChars|318|
|addendumChars|1258|
|projectContextChars|1155|
|maxIn|5184|
|maxCacheRead|2899|
|finalTextChars|4913|
|thinkingCharsTotal|8097|
|stopReasons|toolUse,toolUse,toolUse,toolUse,toolUse,stop|

## Workers

|tabId|transcript|toolCalls|naturalFinish|lastStop|workingStop|forcedTurn|guardAbort|dupRead|epem|xmlToolCall|xmlRescued|maxIn|maxCacheRead|finalText|incomplete|
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
|6c8c339d|2026-12-07T11-17-03-436Z_01a25038-b54c-72b2-88bc-6c06c31f56b0.jsonl|7|true|stop|error|true|0|1|0|0|false|7295|3039|2191|false|
|10017eca|2026-12-07T11-17-03-453Z_01a25038-b55d-72b2-88bc-6c08ee73e6e7.jsonl|3|true|stop|aborted|true|0|0|0|0|false|4340|3132|992|false|
|27ee59b0|2026-12-07T11-19-26-639Z_01a2503a-e4af-72b2-88bc-6c0bb75fec56.jsonl|8|true|stop|error|true|0|4|0|0|false|7085|3042|1500|false|
|66ae8b07|2026-12-07T11-19-31-735Z_01a2503a-f897-72b2-88bc-6c0cbd4d03af.jsonl|6|true|stop|aborted|true|0|0|0|0|false|4823|3151|718|false|
|82e7a5d1|2026-12-07T11-21-18-299Z_01a2503c-98db-72b2-88bc-6c0ec7885f8a.jsonl|7|true|stop|aborted|true|0|0|0|0|false|6687|3058|1397|false|
|eaa80c59|2026-12-07T11-22-04-229Z_01a2503d-4c45-72b2-88bc-6c113d51b1b9.jsonl|8|true|stop|error|true|0|1|0|0|false|6864|6506|1493|false|
|9a02514e|2026-12-07T11-24-09-983Z_01a2503f-377f-72b2-88bc-6c139340a3ab.jsonl|12|true|stop|error|true|0|2|0|0|false|7692|5070|1689|false|
|5282965d|2026-12-07T11-24-44-763Z_01a2503f-bf5b-72b2-88bc-6c156a787e44.jsonl|17|true|stop|error|true|0|3|0|2|false|8005|8514|782|true|
|3d14873c|2026-12-07T11-28-08-120Z_01a25042-d9b8-72b2-88bc-6c1713d05df3.jsonl|12|true|stop|error|true|0|0|0|0|false|7560|5529|924|false|
|7a846f97|2026-12-07T11-28-08-140Z_01a25042-d9cc-72b2-88bc-6c1812c8dfbc.jsonl|4|true|stop|aborted|true|0|0|0|0|false|3857|3132|1217|false|
|e8f488ea|2026-12-07T11-29-57-440Z_01a25044-84c0-72b2-88bc-6c1ba8cd41d9.jsonl|14|true|stop|error|true|0|0|0|0|false|7716|6994|1077|false|

## Totals

- workerCount: 11 (manifest workerCount=11, naturalFinish=11, workingNaturalFinish=0, forcedTurn=11)
- guardAbortCount: 0 · dupReadTotal: 11 · epemTotal: 0
- xmlRepairTriggeredCount: 1 · xmlRepairRescuedCount: 0 · incompleteSynthesisCount: 1
- coordinator static: staticTotalChars=2785 · preambleChars=318 · addendumChars=1258 · projectContextChars=1155
- coordinator usage: maxIn=5184 · maxCacheRead=2899 · maxInAll=8005 · maxCacheReadAll=8514
