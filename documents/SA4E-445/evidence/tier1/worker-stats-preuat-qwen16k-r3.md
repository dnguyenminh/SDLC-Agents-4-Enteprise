# SA4E-445 — Worker stats (Tier-2) — tag `preuat-qwen16k-r3`

- Generated: 2026-12-07T00:09:35.290Z · Manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r3.entry.json` · coordTabId: `0a8fb22d-d569-4dbc-b166-579bb95be4e9`
- Window: 2026-12-06T12:52:40.454Z → 2026-12-06T13:04:52.551Z · resolver: `auto-delegation-in-run-window`
- Coordinator transcript: `2026-12-06T12-52-43-793Z_01a24b69-f090-70ae-bd90-28f0a64a2cc5.jsonl`

## Coordinator

|metric|value|
|---|---|
|staticTotalChars|26778|
|preambleChars|126|
|addendumChars|20388|
|projectContextChars|2253|
|maxIn|1996|
|maxCacheRead|11586|
|finalTextChars|0|
|thinkingCharsTotal|8140|
|stopReasons|aborted,toolUse,length|

## Workers

|tabId|transcript|toolCalls|naturalFinish|lastStop|workingStop|forcedTurn|guardAbort|dupRead|epem|xmlToolCall|xmlRescued|maxIn|maxCacheRead|finalText|incomplete|
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
|fb1c2848|2026-12-06T12-53-06-692Z_01a24b6a-4a04-70ae-bd90-28f24ae1d0b4.jsonl|8|true|stop|error|true|0|3|0|0|false|5180|3031|1303|false|
|6a8fd0bf|2026-12-06T12-53-06-704Z_01a24b6a-4a10-70ae-bd90-28f5bdafe943.jsonl|7|true|stop|aborted|true|0|0|0|0|false|4676|4811|1700|false|
|4f6cb231|2026-12-06T12-54-45-806Z_01a24b6b-cd2e-70ae-bd90-28f637ecd554.jsonl|10|true|stop|error|true|0|5|0|1|false|5393|3035|576|true|
|8fcb0fe4|2026-12-06T12-55-35-241Z_01a24b6c-8e48-70ae-bd90-28f8ebe5c812.jsonl|12|true|stop|aborted|true|0|0|0|0|false|5342|5861|1653|false|
|688bcadb|2026-12-06T12-56-21-629Z_01a24b6d-437c-70ae-bd90-28fb2382be50.jsonl|12|true|stop|error|true|0|2|0|0|false|5045|2540|1622|false|
|5c1357b3|2026-12-06T12-58-02-736Z_01a24b6e-ce70-70ae-bd90-28fdbc77cd91.jsonl|10|true|stop|aborted|true|0|2|0|1|false|5310|3032|371|true|
|b24aa3e6|2026-12-06T12-58-14-554Z_01a24b6e-fc9a-70ae-bd90-28ff624ee32a.jsonl|15|true|stop|aborted|true|0|1|0|0|false|5206|4322|943|false|
|6f83e439|2026-12-06T13-00-14-730Z_01a24b70-d20a-70ae-bd90-2900dfce0b66.jsonl|6|true|stop|error|true|0|0|0|0|false|4970|2545|919|false|
|c26d16ae|2026-12-06T13-00-59-371Z_01a24b71-806b-70ae-bd90-29020e71262a.jsonl|8|true|stop|error|true|0|0|0|0|false|5192|3159|752|false|
|0fc8eadb|2026-12-06T13-00-59-418Z_01a24b71-809a-70ae-bd90-290536a3c3ee.jsonl|8|true|stop|error|true|0|4|0|1|false|5137|3162|529|true|
|4bcde07f|2026-12-06T13-02-28-512Z_01a24b72-dca0-70ae-bd90-2906036d84ef.jsonl|3|true|stop|aborted|true|0|0|0|0|false|2560|2887|605|false|

## Totals

- workerCount: 11 (manifest workerCount=11, naturalFinish=11, workingNaturalFinish=0, forcedTurn=11)
- guardAbortCount: 0 · dupReadTotal: 17 · epemTotal: 0
- xmlRepairTriggeredCount: 3 · xmlRepairRescuedCount: 0 · incompleteSynthesisCount: 3
- coordinator static: staticTotalChars=26778 · preambleChars=126 · addendumChars=20388 · projectContextChars=2253
- coordinator usage: maxIn=1996 · maxCacheRead=11586 · maxInAll=5393 · maxCacheReadAll=11586
