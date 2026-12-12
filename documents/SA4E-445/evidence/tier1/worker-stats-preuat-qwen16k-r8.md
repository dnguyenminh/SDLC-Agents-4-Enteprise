# SA4E-445 — Worker stats (Tier-2) — tag `preuat-qwen16k-r8`

- Generated: 2026-12-07T19:10:22.958Z · Manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r8.entry.json` · coordTabId: `9b577795-9533-458b-bc17-ba2ebadcf10b`
- Window: 2026-12-07T18:53:03.706Z → 2026-12-07T19:10:06.010Z · resolver: `auto-delegation-in-run-window`
- Coordinator transcript: `2026-12-07T18-53-06-355Z_01a251da-3bb1-7764-83fc-9159eee79fe3.jsonl`

## Coordinator

|metric|value|
|---|---|
|staticTotalChars|2785|
|preambleChars|318|
|addendumChars|1258|
|projectContextChars|1155|
|maxIn|982|
|maxCacheRead|4743|
|finalTextChars|3597|
|thinkingCharsTotal|4000|
|stopReasons|aborted,stop|

## Workers

|tabId|transcript|toolCalls|naturalFinish|lastStop|workingStop|forcedTurn|guardAbort|dupRead|epem|xmlToolCall|xmlRescued|maxIn|maxCacheRead|finalText|incomplete|
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
|4e083ead|2026-12-07T18-53-29-346Z_01a251da-9582-7764-83fc-915a2f10b25d.jsonl|3|true|stop|aborted|true|0|0|0|0|false|4128|1800|4546|false|
|1835a724|2026-12-07T18-53-30-709Z_01a251da-9ad5-7764-83fc-915d216f5e7e.jsonl|11|true|stop|error|true|0|0|0|0|false|7102|3242|1445|false|
|229fc479|2026-12-07T18-56-59-853Z_01a251dd-cbcd-7764-83fc-915f01905668.jsonl|13|true|stop|error|true|0|2|0|0|false|7787|7687|1741|false|
|ad93fe6b|2026-12-07T18-57-17-355Z_01a251de-102b-7764-83fc-9160e18db708.jsonl|8|true|stop|aborted|true|0|0|0|0|false|5005|3144|1483|false|
|71fd4f0b|2026-12-07T19-00-46-831Z_01a251e1-426e-7764-83fc-91622347211e.jsonl|6|true|stop|aborted|true|0|0|0|0|false|6771|4637|2152|false|
|29a90751|2026-12-07T19-00-51-008Z_01a251e1-52bf-7764-83fc-9164bbf66d70.jsonl|10|true|stop|aborted|true|0|2|0|0|false|7213|5638|1156|false|
|8d5a3ea2|2026-12-07T19-05-09-715Z_01a251e5-4553-7764-83fc-91674006f37b.jsonl|15|true|stop|error|true|0|1|0|0|false|7375|7018|1773|false|
|789da2db|2026-12-07T19-05-14-089Z_01a251e5-5669-7764-83fc-91691596b0d5.jsonl|18|true|stop|error|true|0|1|0|0|false|8092|8070|760|false|

## Totals

- workerCount: 8 (manifest workerCount=8, naturalFinish=8, workingNaturalFinish=0, forcedTurn=8)
- guardAbortCount: 0 · dupReadTotal: 6 · epemTotal: 0
- xmlRepairTriggeredCount: 0 · xmlRepairRescuedCount: 0 · incompleteSynthesisCount: 0
- coordinator static: staticTotalChars=2785 · preambleChars=318 · addendumChars=1258 · projectContextChars=1155
- coordinator usage: maxIn=982 · maxCacheRead=4743 · maxInAll=8092 · maxCacheReadAll=8070
