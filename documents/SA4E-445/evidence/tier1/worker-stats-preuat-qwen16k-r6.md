# SA4E-445 — Worker stats (Tier-2) — tag `preuat-qwen16k-r6`

- Generated: 2026-12-07T12:50:28.297Z · Manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r6.entry.json` · coordTabId: `b4aba449-02d9-42f8-87e6-8127ea7a8346`
- Window: 2026-12-07T12:32:22.267Z → 2026-12-07T12:49:06.348Z · resolver: `auto-delegation-in-run-window`
- Coordinator transcript: `2026-12-07T12-32-35-399Z_01a2507d-dc45-727c-9de8-9dcc105fb46e.jsonl`

## Coordinator

|metric|value|
|---|---|
|staticTotalChars|2785|
|preambleChars|318|
|addendumChars|1258|
|projectContextChars|1155|
|maxIn|1131|
|maxCacheRead|4994|
|finalTextChars|3138|
|thinkingCharsTotal|4000|
|stopReasons|aborted,stop|

## Workers

|tabId|transcript|toolCalls|naturalFinish|lastStop|workingStop|forcedTurn|guardAbort|dupRead|epem|xmlToolCall|xmlRescued|maxIn|maxCacheRead|finalText|incomplete|
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
|95ecb4cc|2026-12-07T12-33-12-933Z_01a2507e-6ee5-727c-9de8-9dce9df895b9.jsonl|8|true|stop|aborted|true|0|0|0|0|false|6447|6762|1679|false|
|e6cded5a|2026-12-07T12-33-12-946Z_01a2507e-6ef2-727c-9de8-9dd114826168.jsonl|3|false|aborted|aborted|false|0|0|0|0|false|3141|3137|0|true|
|1d9ca375|2026-12-07T12-34-59-021Z_01a25080-0d4d-727c-9de8-9dd3c867fbfe.jsonl|7|true|stop|error|true|0|1|0|2|false|7177|7254|226|true|
|8cc054a9|2026-12-07T12-36-24-263Z_01a25081-5a47-727c-9de8-9dd46f794cc0.jsonl|9|false|aborted|aborted|false|0|0|0|0|false|1438|4581|0|true|
|46e60f51|2026-12-07T12-37-00-342Z_01a25081-e736-727c-9de8-9dd7a6697a4c.jsonl|9|true|stop|error|true|0|2|0|0|false|6813|3053|1203|false|
|dba9d655|2026-12-07T12-38-38-862Z_01a25083-680e-727c-9de8-9dd91fcd8c06.jsonl|9|true|stop|aborted|true|0|1|0|0|false|6984|6874|1211|false|
|59774827|2026-12-07T12-39-03-546Z_01a25083-c87a-727c-9de8-9dda2ae9514d.jsonl|10|true|stop|error|true|0|2|0|0|false|7036|4245|529|false|
|f6d2e8f3|2026-12-07T12-41-21-706Z_01a25085-e42a-727c-9de8-9ddc11888289.jsonl|9|true|stop|error|true|0|0|0|0|false|6980|6434|914|false|
|28e7054f|2026-12-07T12-43-11-276Z_01a25087-902c-727c-9de8-9ddef661c6ed.jsonl|11|true|stop|aborted|true|0|0|0|0|false|5396|7077|1907|false|
|06ca38a1|2026-12-07T12-43-11-290Z_01a25087-903a-727c-9de8-9de0ff5294ef.jsonl|12|true|stop|error|true|0|2|0|0|false|7268|3168|2174|false|
|27a695b3|2026-12-07T12-45-56-140Z_01a2508a-142c-727c-9de8-9de2e106e399.jsonl|5|true|stop|aborted|true|0|0|0|0|false|4832|4625|1033|false|

## Totals

- workerCount: 11 (manifest workerCount=11, naturalFinish=9, workingNaturalFinish=0, forcedTurn=9)
- guardAbortCount: 0 · dupReadTotal: 8 · epemTotal: 0
- xmlRepairTriggeredCount: 1 · xmlRepairRescuedCount: 0 · incompleteSynthesisCount: 3
- coordinator static: staticTotalChars=2785 · preambleChars=318 · addendumChars=1258 · projectContextChars=1155
- coordinator usage: maxIn=1131 · maxCacheRead=4994 · maxInAll=7268 · maxCacheReadAll=7254
