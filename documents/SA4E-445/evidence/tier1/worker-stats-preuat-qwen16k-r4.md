# SA4E-445 — Worker stats (Tier-2) — tag `preuat-qwen16k-r4`

- Generated: 2026-12-07T01:02:41.452Z · Manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r4.entry.json` · coordTabId: `45727439-d09e-48ac-8972-a2616f6939a7`
- Window: 2026-12-07T00:45:58.083Z → 2026-12-07T01:02:26.208Z · resolver: `auto-delegation-in-run-window`
- Coordinator transcript: `2026-12-07T00-46-00-530Z_01a24df6-f751-72c3-8c6e-4a833cc85b3d.jsonl`

## Coordinator

|metric|value|
|---|---|
|staticTotalChars|2785|
|preambleChars|318|
|addendumChars|1258|
|projectContextChars|1155|
|maxIn|3244|
|maxCacheRead|4867|
|finalTextChars|5430|
|thinkingCharsTotal|6518|
|stopReasons|aborted,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,aborted,stop|

## Workers

|tabId|transcript|toolCalls|naturalFinish|lastStop|workingStop|forcedTurn|guardAbort|dupRead|epem|xmlToolCall|xmlRescued|maxIn|maxCacheRead|finalText|incomplete|
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
|a581d390|2026-12-07T00-46-41-061Z_01a24df7-95a4-72c3-8c6e-4a849d5d2ce4.jsonl|4|true|stop|aborted|true|0|0|0|0|false|4438|3137|1271|false|
|f9790b87|2026-12-07T00-46-41-074Z_01a24df7-95b2-72c3-8c6e-4a86dd67d384.jsonl|7|true|stop|error|true|0|2|0|0|false|7270|3038|1168|false|
|19cfb270|2026-12-07T00-48-59-270Z_01a24df9-b186-72c3-8c6e-4a8821e1e324.jsonl|9|true|stop|error|true|0|1|0|0|false|7618|4284|1454|false|
|589de5d1|2026-12-07T00-49-21-684Z_01a24dfa-0914-72c3-8c6e-4a8bad738a9c.jsonl|7|true|stop|aborted|true|0|0|0|0|false|5195|3148|734|false|
|70ea969d|2026-12-07T00-51-10-787Z_01a24dfb-b342-72c3-8c6e-4a8c8466e46f.jsonl|8|true|stop|aborted|true|0|0|0|0|false|6118|3299|1089|false|
|5bc45d9f|2026-12-07T00-51-40-806Z_01a24dfc-2886-72c3-8c6e-4a8e34afac37.jsonl|7|true|stop|aborted|true|0|1|0|0|false|6973|6120|2477|false|
|decc9fdd|2026-12-07T00-53-53-664Z_01a24dfe-2f80-72c3-8c6e-4a918f8fa6f5.jsonl|10|true|stop|error|true|0|2|0|0|false|7243|3074|1281|false|
|6ad5ec42|2026-12-07T00-54-45-220Z_01a24dfe-f8e4-72c3-8c6e-4a939e8ed6f6.jsonl|7|true|stop|error|true|0|0|0|2|false|5058|7172|339|true|
|909b0f6d|2026-12-07T00-56-15-947Z_01a24e00-5b4b-72c3-8c6e-4a94b2c02daa.jsonl|18|true|stop|error|true|0|0|0|0|false|8566|8293|1267|false|

## Totals

- workerCount: 9 (manifest workerCount=9, naturalFinish=9, workingNaturalFinish=0, forcedTurn=9)
- guardAbortCount: 0 · dupReadTotal: 6 · epemTotal: 0
- xmlRepairTriggeredCount: 1 · xmlRepairRescuedCount: 0 · incompleteSynthesisCount: 1
- coordinator static: staticTotalChars=2785 · preambleChars=318 · addendumChars=1258 · projectContextChars=1155
- coordinator usage: maxIn=3244 · maxCacheRead=4867 · maxInAll=8566 · maxCacheReadAll=8293
