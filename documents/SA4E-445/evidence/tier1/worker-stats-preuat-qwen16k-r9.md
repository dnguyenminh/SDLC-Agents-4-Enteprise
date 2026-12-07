# SA4E-445 — Worker stats (Tier-2) — tag `preuat-qwen16k-r9`

- Generated: 2026-12-07T20:42:45.002Z · Manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r9.entry.json` · coordTabId: `ec855414-cc8d-4814-9038-b8902c8d80b8`
- Window: 2026-12-07T20:27:45.766Z → 2026-12-07T20:42:26.382Z · resolver: `auto-delegation-in-run-window`
- Coordinator transcript: `2026-12-07T20-27-49-210Z_01a25230-f258-73ce-a0be-78e75ca36802.jsonl`

## Coordinator

|metric|value|
|---|---|
|staticTotalChars|2785|
|preambleChars|318|
|addendumChars|1258|
|projectContextChars|1155|
|maxIn|1018|
|maxCacheRead|4819|
|finalTextChars|2846|
|thinkingCharsTotal|4002|
|stopReasons|aborted,stop|

## Workers

|tabId|transcript|toolCalls|naturalFinish|lastStop|workingStop|forcedTurn|guardAbort|dupRead|epem|xmlToolCall|xmlRescued|maxIn|maxCacheRead|finalText|incomplete|
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
|effc59c2|2026-12-07T20-28-31-770Z_01a25231-989a-73ce-a0be-78e9c58fc6e8.jsonl|3|true|stop|aborted|true|0|0|0|1|false|4276|3138|2308|false|
|a7cf90ea|2026-12-07T20-28-31-788Z_01a25231-98ac-73ce-a0be-78eb03147577.jsonl|9|true|stop|aborted|true|0|1|0|0|false|7011|3037|1885|false|
|24980a55|2026-12-07T20-31-04-717Z_01a25233-ee0d-73ce-a0be-78ed6e6dafdb.jsonl|9|true|stop|error|true|0|2|0|0|false|7286|3040|1627|false|
|b53f7c6b|2026-12-07T20-31-53-792Z_01a25234-adc0-73ce-a0be-78efe541a9b9.jsonl|6|true|stop|aborted|true|0|0|0|0|false|4987|3142|2385|false|
|01d45a4c|2026-12-07T20-33-56-851Z_01a25236-8e73-73ce-a0be-78f03ff95a02.jsonl|9|true|stop|error|true|0|1|0|0|false|6629|3057|1095|false|
|bc91bb46|2026-12-07T20-34-39-035Z_01a25237-333b-73ce-a0be-78f21380e8ac.jsonl|5|true|stop|aborted|true|0|1|0|0|false|5309|3039|1595|false|
|86b1fa41|2026-12-07T20-36-42-041Z_01a25239-13b8-73ce-a0be-78f5df87562d.jsonl|13|true|stop|error|true|0|0|0|0|false|7666|8232|421|false|
|1998a515|2026-12-07T20-37-39-782Z_01a25239-f546-73ce-a0be-78f709b0b37e.jsonl|6|true|stop|aborted|true|0|0|0|0|false|6634|7628|908|false|
|c82439f2|2026-12-07T20-39-53-689Z_01a2523c-0059-73ce-a0be-78f9b7dd7a44.jsonl|5|true|stop|aborted|true|0|0|0|0|false|4689|3272|1068|false|

## Totals

- workerCount: 9 (manifest workerCount=9, naturalFinish=9, workingNaturalFinish=0, forcedTurn=9)
- guardAbortCount: 0 · dupReadTotal: 5 · epemTotal: 0
- xmlRepairTriggeredCount: 1 · xmlRepairRescuedCount: 0 · incompleteSynthesisCount: 0
- coordinator static: staticTotalChars=2785 · preambleChars=318 · addendumChars=1258 · projectContextChars=1155
- coordinator usage: maxIn=1018 · maxCacheRead=4819 · maxInAll=7666 · maxCacheReadAll=8232
