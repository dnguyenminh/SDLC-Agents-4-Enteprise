# Trajectory fixtures (SA4E-445)

Sanitized, small `.jsonl` replays of real-session failures. One event per line:
`{ type, toolName, input, content?, isError?, meta }`. `type` selects the live guard.

## Add a new bug-session fixture (< 2 min)

1. Copy an existing `.jsonl` here; name it `<area>-<symptom>.jsonl`.
2. Keep ONE event per invariant; set `meta.expect` + `meta.source` (session id).
3. NEVER store tokens, secrets, or full transcripts — trim to the breaking call/result.
4. Platform-specific events: add `meta.platform` (`win32`/`linux`) — others skip.
5. Register the file in `trajectory-replay.gate.test.ts` → `FIXTURES`.
6. Run `npm run test:replay` (from `extension/`) — 100% pass = done.
