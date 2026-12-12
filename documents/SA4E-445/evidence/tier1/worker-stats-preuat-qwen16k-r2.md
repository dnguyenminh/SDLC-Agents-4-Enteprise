# SA4E-445 — Worker stats (Tier-2) — tag `preuat-qwen16k-r2`

- Generated: 2026-12-07T00:05:14.678Z · Manifest: `documents/SA4E-445/scorecards/e2e-preuat-qwen16k-r2.entry.json` · coordTabId: `ee20d4f6-c714-4215-ad66-058e75796dd4`
- Window: 2026-12-06T06:57:55.634Z → 2026-12-06T07:24:46.632Z · resolver: `caller-tab-id`
- Coordinator transcript: `2026-12-06T06-57-57-745Z_01a24a25-23f0-734b-8435-7b1e7f64ff24.jsonl`

## Coordinator

|metric|value|
|---|---|
|staticTotalChars|31792|
|preambleChars|126|
|addendumChars|20388|
|projectContextChars|2253|
|maxIn|16289|
|maxCacheRead|12650|
|finalTextChars|0|
|thinkingCharsTotal|15601|
|stopReasons|aborted,aborted,toolUse,toolUse,stop,length,toolUse,stop,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,toolUse,length,length|

## Workers

|tabId|transcript|toolCalls|naturalFinish|lastStop|workingStop|forcedTurn|guardAbort|dupRead|epem|xmlToolCall|xmlRescued|maxIn|maxCacheRead|finalText|incomplete|
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
|b07edfda|2026-12-06T06-58-33-046Z_01a24a25-add6-734b-8435-7b20b35e84d5.jsonl|12|true|stop|error|true|0|6|0|0|false|5550|2519|2307|false|
|cf1140d9|2026-12-06T06-58-33-059Z_01a24a25-ade3-734b-8435-7b23967fbea8.jsonl|4|true|stop|aborted|true|0|0|0|0|false|4448|3131|2339|false|
|920f473e|2026-12-06T07-01-39-917Z_01a24a28-87cd-734b-8435-7b24802ba783.jsonl|35|true|stop|aborted|true|0|16|0|0|false|5779|3510|743|false|
|867e805a|2026-12-06T07-01-45-371Z_01a24a28-9d1a-734b-8435-7b268e8739ce.jsonl|5|true|stop|aborted|true|0|0|0|0|false|4713|3138|1277|false|
|bc0196d9|2026-12-06T07-05-08-497Z_01a24a2b-b691-734b-8435-7b28db83d465.jsonl|15|true|stop|aborted|true|0|1|0|0|false|5261|2537|1539|false|
|9a01ee9b|2026-12-06T07-09-32-044Z_01a24a2f-bc0c-734b-8435-7b2b9ba5714e.jsonl|7|true|stop|aborted|true|0|0|0|0|false|5051|3034|1204|false|
|a7e1423a|2026-12-06T07-09-56-727Z_01a24a30-1c76-734b-8435-7b2c03febc7e.jsonl|15|true|stop|aborted|true|0|0|0|0|false|5331|3072|758|false|
|58153b20|2026-12-06T07-13-00-645Z_01a24a32-eae4-734b-8435-7b2fa11b3599.jsonl|16|true|stop|aborted|true|0|2|0|0|false|5449|6781|536|false|
|fd8ced8b|2026-12-06T07-15-44-840Z_01a24a35-6c47-734b-8435-7b318b6567fe.jsonl|2|true|stop|aborted|true|0|0|0|1|false|3310|0|504|true|
|a5e58060|2026-12-06T07-15-44-851Z_01a24a35-6c53-734b-8435-7b33aba3b3ce.jsonl|1|true|stop|aborted|true|0|0|0|0|false|2565|1798|951|false|
|261b8054|2026-12-06T07-21-31-403Z_01a24a3a-b60a-734b-8435-7b358929974e.jsonl|6|true|stop|aborted|true|0|0|0|1|false|3933|2752|561|true|

## Totals

- workerCount: 11 (manifest workerCount=11, naturalFinish=11, workingNaturalFinish=0, forcedTurn=11)
- guardAbortCount: 0 · dupReadTotal: 25 · epemTotal: 0
- xmlRepairTriggeredCount: 2 · xmlRepairRescuedCount: 0 · incompleteSynthesisCount: 2
- coordinator static: staticTotalChars=31792 · preambleChars=126 · addendumChars=20388 · projectContextChars=2253
- coordinator usage: maxIn=16289 · maxCacheRead=12650 · maxInAll=16289 · maxCacheReadAll=12650
