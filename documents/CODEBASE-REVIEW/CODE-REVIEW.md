# Code Standards Review — CODEBASE (main @ ebfda683)

**Reviewer:** dev-agent (code-standards review, Phase 5 style)
**Date:** 2026-11-22
**Scope:** `backend/src/**/*.ts` (TypeScript/Hono engine), `extension/src/**/*.ts` (VS Code extension), `backend/servers/fastapi/**/*.py` (quick pass).
**Exclusions:** generated code (`backend/src/modules/pega/expression/generated/*`), test shims (`extension/src/test/svelte-shim/**`).
**Standards applied:** SOLID, 200 lines/file, 20 lines/function, no error swallowing, no hardcoding, naming/structure consistency.

---

## 1. Executive Summary

Tổng số findings: **24** — nhóm theo severity bên dưới.

| Severity | Count | Tóm tắt |
|---|---|---|
| Critical | 0 | Không tìm thấy vi phạm bảo mật / dữ liệu nghiêm trọng trong phạm vi review |
| High | 4 | Violation size limit nặng (top files), duplication rõ giữa 2 package, CJS `require` rải rác trong extension ESM, `activate()` god-function |
| Medium | 11 | Violation size limit nhẹ hơn, functions >20 dòng, error swallow có chủ đích nhưng không log, `as any`/`as never` over-use |
| Low | 7 | Magic numbers, console.log trong extension, minor smells |
| Info | 2 | Positive observations (patterns tốt nên giữ) |

> **Lưu ý phương pháp:** review dựa trên static analysis (line counts, regex, đọc top files). KHÔNG chạy build/test. Function-length được đếm bằng heuristic brace-depth (ước tính, có thể sai ±20% cho method/class — chỉ tin số cho top-level functions).

### Top 5 files cần ưu tiên fix

| # | File | Lý do |
|---|---|---|
| 1 | `extension/src/pi-workflow/peer/tab-tools.ts` (833 dòng) | File lớn nhất, chứa 4+ tool handlers (spawn/close/parallel/sequential), SRP rõ ràng. Có catch `{}` no-op (L770, L816). Dễ tách thành `tab-tools-spawn.ts`, `tab-tools-parallel.ts`, `tab-tools-sequential.ts`. |
| 2 | `backend/src/engine/db/migration-v6.ts` (517 dòng) + `migration-v6-pg.ts` (367) | DDL thuần, vi phạm size limit nhưng có thể chấp nhận (DDL additive). Vấn đề thực: **bản SQLite + bản PG là 2 source of truth** — nguy cơ drift. Nên tách DDL thành string constants riêng, hoặc sinh PG từ SQLite. |
| 3 | `extension/src/extension.ts` — `activate()` 133 dòng | God-function: migration config + proxy + tree view + design-gate + workspace init. Vi phạm SRP + size/function. Nên tách từng nhóm ra files riêng (một phần đã làm trong `extension/registration/*` nhưng `activate` vẫn còn là orchestrator khổng lồ). |
| 4 | `backend/src/server/routes/pega-routes-crawl.ts` (178 dòng hàm `registerPegaCrawlRoutes`) | Một function register 4 routes, dùng `(service as any).memoryEngine.getAdapter()` (vi phạm encapsulation + type safety). Cần interface public trên PegaService. |
| 5 | `extension/src/chat-panel/message-handler.ts` (26 `as any`) | `handle()` 108 dòng switch-case, cast `as any` liên tục cho message payloads — mất type safety ở biên webview↔extension. Nên dùng discriminated union (đã có `ChatWebviewToExtMessage` — cần khai báo đủ fields). |

---

## 2. Findings Chi Tiết

### 2.1 HIGH

| ID | Severity | File:Line | Issue | Standard | Gợi ý fix |
|---|---|---|---|---|---|
| H-01 | High | `extension/src/pi-workflow/peer/tab-tools.ts` (833 dòng) | File vượt 4x giới hạn 200 dòng. Chứa: params typebox (52-112), persona parsing (140-195), spawn single (274-371), spawn parallel blocking (640-830), async parallel (456-550), sequential (558-582), finalize (585-638) — 5+ responsibilities. | Size limit / SRP | Tách thành: `tab-tools-schemas.ts` (params + persona), `tab-tools-spawn.ts`, `tab-tools-parallel.ts` (blocking+async+sequential+finalize), giữ `tab-tools.ts` làm registration façade. |
| H-02 | High | `extension/src/extension.ts:40-172` | `activate()` 133 dòng làm: migrate namespace → migrate keys → register Settings → tree view → proxy init → global fetch patch → design-gate env → workspace init → upgrade check → 4 design-gate commands (mỗi command 15-20 dòng + closures `resolveWorkspace`/`gateConfig`/`showReport` lặp 2 lần). | SRP / size-function | Mỗi nhóm đã có module (xem `extension/src/extension/registration/*`): port code vào đó; `activate()` còn lại ~40 dòng thuần wiring. Closures `resolveWorkspace`/`gateConfig`/`showReport` lặp cho static/rendered → 1 function `registerDesignGateCommand(mode)`. |
| H-03 | High | `extension/src` — 57 chỗ `require()` trong code ESM | CJS `require('fs')`/`require('path')` rải rác (vd `adapter-core.ts:291` `const fs = require('fs')` trong class, `chat-panel-provider/code-actions.ts`, `ChatStateManager/fs-helpers.ts` 12 chỗ...). Vi phạm module convention: extension build ESM nhưng dùng CJS require → không tree-shakeable, dễ break khi migrate pure-ESM. | Structure / module boundaries | Replace bằng static `import * as fs from 'node:fs'` (đã dùng pattern này ở nhiều file khác trong cùng extension). |
| H-04 | High | `backend/src/engine/tools/drawio-*` ↔ `extension/src/tools/drawio/*` | **Duplication 18/18 files** giữa 2 package: `drawio-xml-utils.ts` (103 dòng) **giống hệt 100%** (verify byte-identical, 5206 bytes ×2); `drawio-writer.ts`, `drawio-tool.ts`, `drawio-repair.ts`, `drawio-geometry.ts` gần giống (173/161, 154/99, 200/200, 154/148 dòng — khác nhau do backend variant có logic server-side). Nguy cơ drift: sửa 1 bên, bên kia lỗi. | DRY | Trích shared package `packages/drawio-core` (workspace npm) hoặc copy từ 1 source duy nhất + build step. Tối thiểu: `drawio-xml-utils.ts` phải là 1 file duy nhất. |

### 2.2 MEDIUM

| ID | Severity | File:Line | Issue | Standard | Gợi ý fix |
|---|---|---|---|---|---|
| M-01 | Medium | `backend/src/engine/db/migration-v6.ts` (517 dòng) | DDL v6 ~38 tables trong 1 template string. `migration-v6-pg.ts` (367) là bản song song cho PG. 2 source of truth. | Size limit / DRY | Chấp nhận >200 dòng cho DDL file (note trong report), nhưng: tách DDL thành `schema-v6-sqlite.ts` + `schema-v6-pg.ts` (constants) và 1 runner chung; thêm test parity SQLite↔PG. |
| M-02 | Medium | `extension/src/pi-workflow/pi-workflow-adapter/adapter-session-turns.ts` (477) | `runTurn` (147-270, ~120 dòng) + `invoke`/`invokeChat`/`tryAgentSwitchPrefix`/`maybeAutoDelegate` — nhiều responsibility: serialization, cancellation, auto-delegation, agent-switch. | SRP | Tách `runTurn` logic: `turn-serialization.ts` (FIFO queue + cancel race), `auto-delegation.ts` (đang có `peer/auto-delegate.ts` — merge lại), `agent-switch-prefix.ts`. |
| M-03 | Medium | `extension/src/pi-workflow/pi-workflow-adapter/adapter-core.ts` (401) | `selectAgent` (247-388, 142 dòng) đọc file + parse + build host opts + error paths — nên tách `load-agent-info.ts` (fs+parse) và `build-host-options.ts`. `require('fs')` inline (L291) — xem H-03. | Size-function / SRP | Extract helpers; import type-safe. |
| M-04 | Medium | `extension/src/services/ProviderConfigService.ts` (476) | Class làm 5 việc: profiles CRUD (globalState/memento fallback), current state assembly (19 fields), Pega config, models fetch, secrets. `safeGet` có catch-all `{ return undefined }` (L257) — log mất. | SRP / error-handling | Tách `ProfilesStore.ts` (read/write profiles + active id), giữ `ProviderConfigService` cho state assembly. `safeGet`: thêm `debugLog` trước return. |
| M-05 | Medium | `extension/src/pi-workflow/session-host/create-host.ts` (296) | `createHost` 170 dòng (L136-305): budget calc + skeleton allocation + gate + session creation. Nhiều magic numbers: `WORKER_SKELETON_BUDGET_RATIO = 0.30`, `16384`, `4096`, `1200`, `2000`, `500` (SDK_BASE_PROMPT_RESERVE) — UAT-tuned, không có doc nguồn. | Magic numbers / SRP | Group constants vào `session-budget-config.ts` với comment nguồn (ticket/ADR). Tách `skeleton-budget.ts` (lines 203-226). |
| M-06 | Medium | `extension/src/chat-panel/chat-panel-provider.ts` (338) | Provider class + constructor wiring 10 deps. `getActiveTabId()` (138-142) trả về `"default"` hardcoded — dead code (comment thừa nhận "fallback to default", nhưng engine có `getActiveTabId()` thật). | Dead code / naming | Xóa private `getActiveTabId()` hoặc implement thật từ `stateManager`. |
| M-07 | Medium | `extension/src/chat-panel/message-handler.ts:47-154` (handle 108 dòng) + 26 `as any` | Switch-case dispatcher, cast `as any` cho fields message (L58, 66, 79, 80, 105, 114, 120, 122, 127, 137, 144-151...). `ChatWebviewToExtMessage` union không đủ fields → phải cast. | Missing types | Khai báo đủ fields trong `message-protocol.ts` (discriminated union per message type) → xóa `as any`. |
| M-08 | Medium | `backend/src/server/routes/pega-routes-crawl.ts:87,151,172` | `(service as any).memoryEngine.getAdapter()` — access private member qua cast, 3 lần. PegaService không expose interface cho adapter access. | DIP / encapsulation | Thêm method public trên PegaService: `getCrawlPlanner()` / `getCrawlerAdapter()` thay vì expose `memoryEngine`. |
| M-09 | Medium | `extension/src/pi-workflow/session-host/turn-pump.ts:91-93` | `try { hooks.onToolEvent(live); } catch {}` + `} catch {}` ngoài — swallow error không log. Tool-event hook lỗi → turn pump im lặng. | Error handling | `logger.debug` trong catch (hook failure non-fatal nhưng cần evidence). |
| M-10 | Medium | `extension/src/pi-workflow/session-host/session-evidence-purge.ts:31,38` | `try { await bridge.callTool('mem_delete', ...); } catch {}` — purge thất bại không log, state evidence store không nhất quán (KB có entry, local store không). | Error handling | catch → `logger.warn({ err }, 'evidence purge item failed')` + count failures. |
| M-11 | Medium | `backend/src/modules/orchestration/content-proxy/artifact-source.ts:44,61` | `resolveArtifact(artifact: any, ...)`, `resolveContentBlock(block: any, ...)` — 2 entry points public nhận `any`. File 223 dòng (>200). | Missing types / size | Định nghĩa `ArtifactInput` / `ContentBlock` interfaces (shapes đã rõ trong body: output_base64/data/url/uri/path/type/resource/mimeType). |

### 2.3 LOW

| ID | Severity | File:Line | Issue | Standard | Gợi ý fix |
|---|---|---|---|---|---|
| L-01 | Low | `extension/src/pi-workflow/peer/tab-tools.ts:350,574,596` | `480_000` (worker timeout default) hardcoded 3 lần; `resolveConcurrencyLimit` trả về `2`/`5` (L442) không doc nguồn. | Magic numbers | `DEFAULT_WORKER_TIMEOUT_MS` trong `peer/constants.ts`; concurrency → config. |
| L-02 | Low | `extension/src/pi-workflow/pi-workflow-adapter/session-turn-stream-loop.ts:102-270` (loop 170 dòng, trong file 284) | `runStreamLoopTurn` — for(;;) với state máy 10 biến local (`continuesLeft`, `batchIndex`, `hasSynthesized`, `lastRes`, `lastSawToken`, `lastThinkingChars`, `lastLoopReason`...). | SRP (giant function) | Extract state machine object `StreamLoopState` + 2-3 helper (handleRepetition, handleBatchContinuation). |
| L-03 | Low | `extension/src/panels/enrichment-dashboard-panel/html-script.ts:10` (function 132 dòng) | HTML+JS template string cho dashboard panel — không review được bằng tooling, dễ XSS (innerHTML). | Structure / security | Đã có `panel-html-token.test.ts` — giữ, nhưng thêm sanitize test; cân nhắc tách JS riêng. |
| L-04 | Low | `backend/src/index.ts:154-162` | `process.on('uncaughtException')` không exit — có chủ đích (comment giải thích rõ) nhưng là anti-pattern cho production; nếu có bug lặp, process zombie. | Error-handling (policy) | Giữ với flag config `CODE_INTEL_KEEPALIVE_ON_FATAL` (default false → exit). |
| L-05 | Low | `backend/src/config/index.ts` (204 dòng) | `getWorkspacePath` (L34-41) và `getEngineWorkspacePath` (L55-74) trùng logic argv/env 20 dòng; `resolvePort`/`resolveViewerPort` giống nhau. | DRY | Extract `readArgOrEnv(argName, envName, defaultVal)` helper. |
| L-06 | Low | `extension/src` — `console.*`: 248 (backend 102) | Extension dùng `console.log/debug/warn` thay vì OutputChannel/logger; backend chủ yếu dùng pino (102 console còn lại cần audit). Backend `index.ts` không có console (đã verify). | Logging standard | Extension: migrate console.* → `debug-logger.ts` (đã có) hoặc OutputChannel. Audit 102 console backend. |
| L-07 | Low | `extension/src/pi-workflow/peer/types.ts` (335 dòng) | File types-only — chấp nhận được vượt 200 (docs-rich), nhưng `PeerRegistryRegistration`/`PeerTask`/... nên có module doc; có 2 hằng số inline trong comment (THREAD_MAX_ENTRIES=50, MAX_PINGPONG_TURNS=5) không import từ constants.ts. | Naming | Đưa constants vào comment hoặc import thật nếu dùng được. |

### 2.4 INFO (positive — giữ nguyên)

| ID | File | Observation |
|---|---|---|
| I-01 | `extension/src/chat/compact/CompactService.ts` (294 dòng) | Orchestrator + delegation làm đúng: pure ops nằm trong `CompactService/*.ts` (ops, state-replace, kb-persist, events). File 294 dòng phần lớn là prompt templates (150-184, 206-241) — có thể tách `prompts.ts`. |
| I-02 | `backend/src/modules/memory/*`, `backend/src/modules/orchestration/*` | Module structure tốt: `definitions/`, `service/`, `dispatchers/`, `__tests__/` tách bạch; DI container được dùng nhất quán; pino logging chuẩn (level + context object). |

---

## 3. Area-by-Area Breakdown

### 3.1 backend/src (TypeScript Hono engine)

- **Tuân thủ tốt:** DI container, pino logging, module boundaries (modules/memory, modules/pega, modules/orchestration...), repository pattern (database/repositories/*), security layering (engine/analyzers/security/*), test coverage dày (hầu như mọi module có `__tests__`).
- **Violations:**
  - Size: **7 files non-test >200 dòng** (top: migration-v6.ts 517, migration-v6-pg.ts 367, artifact-source.ts 223, pega-expr/nodes.ts 205, config/index.ts 204, TaintAnalyzer.ts 200, drawio-repair.ts 200).
  - Functions: top — `registerPegaCrawlRoutes` 178L, `ensurePostgresIndexSchema` 169L, `PegaProjectDetector.detect` 166L, `schemaSql` 157L, `createMcpCrudRoutes` 153L.
  - `as any` 186 lần (top: MysqlAdapter 9, WasmDbSyncAdapter 8, PegaService 8, EntraProviderStrategy 8, MigrationService 7).
  - Empty `catch {}`: 7 chỗ (EntraConfig.ts:43, schema-sso.ts:23-25,49, error-classifier.ts:58, auth/unified.ts:38) — phần lớn là idempotent migrations (accept được) nhưng `unified.ts:38` (refresh token parse) nên log.
  - `(service as any).memoryEngine` trong pega-routes (xem M-08).

### 3.2 extension/src (VS Code extension)

- **Tuân thủ tốt:** nhiều modules đã được extract (chat-panel-provider/*.ts, CompactService/*.ts, PegaStreamIngester/*.ts, IndexerHttpClientChain/*.ts) — pattern "orchestrator + delegates" được áp dụng nhất quán. `pi-workflow/session-host/*` tách bạch tốt (governance, loadout, engine-context...).
- **Violations (nặng hơn backend):**
  - Size: **33 files non-test >200 dòng** — top 10:
    1. `pi-workflow/peer/tab-tools.ts` 833
    2. `pi-workflow-adapter/adapter-session-turns.ts` 477
    3. `services/ProviderConfigService.ts` 476
    4. `pi-workflow-adapter/adapter-core.ts` 401
    5. `chat-panel/chat-panel-provider.ts` 338
    6. `pi-workflow/peer/types.ts` 335 (types-only, nhẹ)
    7. `pi-workflow/session-host/create-host.ts` 296
    8. `chat/compact/CompactService.ts` 294
    9. `pi-workflow-adapter/session-turn-stream-loop.ts` 284
    10. `panels/settings/handlers/ProfileSettingsHandler.ts` 271
  - (SM baseline "60 files >200" bao gồm cả test files — sau khi loại test/generated/shim: **40 files** (33 extension + 7 backend).)
  - CJS `require()` 57 chỗ trong code ESM (xem H-03).
  - `as any` 179 lần; `as never` tập trung ở `pi-workflow/session-host/*` (SDK boundary — pi-coding-agent types không public → `as never` là workaround chấp nhận được nhưng nên có type cast module duy nhất).
  - Empty `catch {}`: 18 chỗ (nhiều ở session-host/turn-pump, peer/tab-tools, session-evidence-purge — xem M-09/M-10).
  - console.* 248 chỗ (top: tests/test-schema-gen.ts 21 — file test harness không phải production; production: backend-local-tools/embed-image.ts 8).

### 3.3 backend/servers/fastapi (Python — quick pass, priority thấp)

- 44 files >200 dòng. Top: `templates/pptx_font_utils.py` 1538, `services/chat/memory_layer.py` 1214, `api/v1/ppt/endpoints/presentation.py` 1054, `templates/fonts_and_slides_preview.py` 1028, `services/image_generation_service.py` 742.
- Error handling: 1 bare `except:` (llm_provider.py:50 — **nên fix**, Python anti-pattern), ~15 `except X: pass` 2-dòng (pptx_font_utils.py 4 chỗ, openai_codex.py 2 chỗ, user_config_store.py 2 chỗ...). 94 chỗ `except Name:` có body (không phải swallow — chỉ đếm được phần single-line).
- print: chỉ 1 statement (tốt).
- **Nhận định:** fastapi service có codebase lớn, file >200 dòng nhiều hơn TS, nhưng trong phạm vi review priority thấp — đề nghị SM quyết định có đưa vào scope ticket riêng hay không.

---

## 4. Recommendations & Prioritized Fix Plan

### P0 (phải fix)

1. **H-01** — Tách `tab-tools.ts` (833 dòng) thành 3-4 files. Risk thấp: pure refactor, test hiện có đủ (`peer/__tests__/`).
2. **H-03** — Loại bỏ 57 `require()` trong extension ESM → `import`. Mechanical, risk rất thấp.
3. **H-04** — Deduplicate `drawio-xml-utils.ts` (byte-identical giữa backend/extension) thành 1 nguồn. Fix các drawio-* gần-dup bằng 1 shared module hoặc build-time copy.
4. **H-02** — Rút gọn `activate()` bằng cách port logic vào `extension/registration/*` (infrastructure đã có).
5. **M-09/M-10** — Thêm log vào các catch-block no-op trong `turn-pump.ts` + `session-evidence-purge.ts` (2 lines mỗi chỗ).

### P1 (nên fix, theo ticket riêng)

6. **M-02** — Tách `runTurn` (adapter-session-turns.ts) thành `turn-serialization.ts` + merge `maybeAutoDelegate` vào `peer/auto-delegate.ts`.
7. **M-03** — Tách `selectAgent` thành `load-agent-info.ts` + `build-host-options.ts` (adapter-core.ts về ~250 dòng).
8. **M-04** — Tách `ProfilesStore.ts` từ ProviderConfigService.
9. **M-07** — Hoàn chỉnh discriminated union `ChatWebviewToExtMessage` → xóa 26 `as any` trong message-handler.ts.
10. **M-08** — Public interface cho PegaService adapter access (xóa 3 `(service as any)`).
11. **L-02** — Extract state machine cho `runStreamLoopTurn`.
12. **L-06** — Migrate `console.*` production → `debug-logger.ts`; audit 102 console backend.

### P2 (nice-to-have)

13. **M-01** — Test parity DDL SQLite↔PG + tách schema constants (migration-v6/v6-pg).
14. **M-05** — Doc nguồn + group constants cho create-host.ts (magic numbers 0.30/16384/4096/1200/2000/500).
15. **M-06** — Xóa dead `getActiveTabId()` trong chat-panel-provider.
16. **M-11** — Type `ArtifactInput`/`ContentBlock` trong artifact-source.ts.
17. **L-01** — `DEFAULT_WORKER_TIMEOUT_MS` constant; concurrency limit → config.
18. **L-04** — Config flag cho uncaughtException keep-alive.
19. **L-05** — Helper `readArgOrEnv` trong config/index.ts.
20. **fastapi:** bare `except:` (llm_provider.py:50) → `except Exception:` + log; tách `pptx_font_utils.py` (1538 dòng) nếu có ticket Python.

---

## 5. Metrics

| Metric | Value | Cách đếm |
|---|---|---|
| Files .ts >200 dòng (non-test, non-generated, non-shim) | **40** (7 backend + 33 extension) | `Measure-Object -Line` per file, loại `__tests__|*.test.ts|generated|svelte-shim` |
| — trong đó SM baseline "60 files" | 60 bao gồm test files; sau loại test: 40 | Cross-check: top 10 của SM khớp 100% (tab-tools 833, session-turn-stream-loop.test 644 (test, loại), adapter-session-turns 477, ProviderConfigService 476, adapter-core 401, chat-panel-provider 338, peer/types 335, create-host 296, CompactService 294) |
| Top-level functions >20 dòng (non-test, cả 2 trees) | **1390/1390 detected** (heuristic) | Brace-depth scan Node.js script; tin cậy cho top-level functions, ước tính cho methods (không đếm riêng method) |
| — functions >100 dòng | 29 | Top: 178L, 170L×2, 169L, 166L, 157L... |
| Catch blocks (non-test) | 1718 total | |
| — empty `catch {}` (truly no-op) | **7 backend + 18 extension** | Regex `catch(...)  { }` 1 dòng; nhiều catch có comment `/* best-effort */` (không đếm là no-op tuyệt đối nhưng cũng không log — xem M-09/M-10) |
| `as any` (non-test) | 186 backend + 179 extension = **365** | grep `\bas any\b` |
| `as never` | tập trung ~20+ trong `pi-workflow/session-host/*` (SDK boundary) | grep |
| `console.*` (non-test) | 102 backend + 248 extension | grep |
| `require(` trong extension ESM | **57** | grep `\brequire\(` |
| TODO/FIXME/HACK | 16 backend + 47 extension | grep |
| Duplication xác minh | 18/18 drawio files tồn tại song song backend↔extension; 1 cặp byte-identical (drawio-xml-utils.ts, 5206B ×2) + 4 cặp near-dup (writer, tool, repair, geometry) | Compare file contents |
| **Coverage đánh giá** | Đọc sâu **16 files** (top violations + backend top + fastapi top), scan regex toàn bộ 2169 files .ts + 225 .py; ước tính review ~5% dòng code, nhưng 100% top-offenders | — |

### Độ tin cậy các số

- Line counts: chính xác (Measure-Object).
- Function lengths: heuristic brace-depth — **under-count** methods dài (vì chỉ detect top-level `function`/arrow-const; method class bị miss nếu signature không match regex). Con số 1390 là **lower bound** cho "functions >20 dòng".
- Empty catch: regex 1-dòng — miss catch multi-dòng chỉ có comment.
