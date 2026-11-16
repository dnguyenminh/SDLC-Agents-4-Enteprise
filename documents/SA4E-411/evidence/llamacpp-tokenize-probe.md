# SA4E-411 DEV-FIX-2 — llama.cpp tokenize endpoint probe (real server)
Date: 2026-11-16 21:56
Binary: C:\llama-server\llama-server.exe  (version 0.1.0-dev build 10448, commit ad1de39e0)
Instance probed: already-running llama-server listening on 127.0.0.1:49978 (read-only POST, body {"content":"hello world"}).
Instance 127.0.0.1:1234 (second llama-server process): POST /tokenize -> 400, /v1/tokenize -> 404 (not used as evidence; different model/config).

| Request | Result |
|---|---|
| POST http://127.0.0.1:49978/tokenize | 200 {"tokens":[14990,1879]} |
| POST http://127.0.0.1:49978/v1/tokenize | 404 Not Found |

Conclusion: the endpoint is served at the server ROOT. A provider baseUrl of the form http://host:port/v1 must have the /v1 suffix removed before appending /tokenize. Pre-fix code produced /v1/tokenize (404 → always fail-open to estimate).
