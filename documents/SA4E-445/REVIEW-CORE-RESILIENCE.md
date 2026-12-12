# SA4E-445 — Code Review: Core Resilience (16K Local LLM Resilience, Evidence Map-Reduce, Dual-Trigger, Graceful Abort)

| | |
|---|---|
| **Ticket** | SA4E-445 — Tổng kết toàn diện kiến trúc 16K Local LLM Resilience, Headless Swarm & Parallel Execution, Evidence Map-Reduce (VSIX 1.55.21) |
| **Phạm vi review** | 10 mục "Core Resilience" (Gap #1–#5, Evidence Map-Reduce, Session Isolation, Dual-Trigger Threshold, stripHistoricalThinking, Graceful Abort) |
| **Agent** | dev-agent (core-resilience) — READ-ONLY code review |
| **Ngày** | 2026-11-20 |
| **Phương pháp** | Đọc code thật trong `extension/src/`, trace call sites để xác nhận wiring runtime (không chỉ dựa vào tên file/định nghĩa). Mỗi mục: verdict + bằng chứng `file:line`. |
| **Codebase snapshot** | `main` @ `ebfda683` (SA4E-411: Release v1.55.24) — các tính năng 16K resilience đã landed trước đó qua SA4E-411/421/422/424 |

---

## 1. Bảng tổng kết 10 mục

| # | Mục | Verdict | Bằng chứng chính |
|---|-----|---------|------------------|
| 1 | Gap #1 — Context Overflow Recovery (400 `exceed_context_size_error` → parse nCtx → cập nhật probe → thu hồi + retry) | ✅ Implemented (sub-item "Turn 1 ≤ 8.500 tokens" ⚠️) | `adapter-session-turns.ts:331-413`, `pi-gateway-provider.ts:28-83`, `context-overflow-recovery.test.ts` |
| 2 | Gap #2 — Per-Step Thinking Budget & Word Repetition Monitor | ✅ Implemented | `session-turn-stream-loop.ts:137-160`, `thinking-budget-cap.ts:19-50`, `assistant-repetition-monitor.ts:61-96`, `chat-render.js:86-99`, `conversation-export-render.ts` |
| 3 | Gap #3 — Progressive Tool Output Compaction | ✅ Implemented | `session-eviction-hook.ts:138-197`, `evidence-compactor.ts:145-184`, `active-tool-cap.ts:165-183`, `intra-turn-budget-gate.ts:126-145`, `pi-provider-base.ts:159-175` |
| 4 | Gap #4 — Dynamic Tool Loadout Pruning (Code-Intel/Memory ưu tiên khi ≤16K) | ✅ Implemented ⚠️ *discrepancy tên file* | `loadout.ts:128-146`, `tool-loadout.ts:30-37` |
| 5 | Gap #5 — Sub-Agent/Peer Context Governance (budget 16K cho peer) | ✅ Implemented | `peer/session-gateway.ts:37-88`, `peer/tab-tools.ts:135-139` |
| 6 | Accumulative Evidence Map-Reduce (RAM + đĩa, tách biệt eviction, phục vụ Final Synthesis) | ⚠️ Partial | `session-evidence-store.ts`, `session-eviction-hook.ts:148-152`, `batch-continuation-bridge.ts:59-96` — **2 discrepancy** (đường đĩa, call site ghi bằng chứng) |
| 7 | Session Isolation & Lifecycle Purge (TTL 24h GC khi khởi động) | ✅ Implemented | `session-evidence-purge.ts:9,58-99`, `adapter-core.ts:121,411-432`, `create-host.ts:68` |
| 8 | Dual-Trigger Dynamic Threshold (không còn hard-code 25; 25/45/80/150 theo nCtx; 70% headroom) | ✅ Implemented | `dynamic-tool-budget.ts:40-85`, `repetitive-tool-call-guard.ts:59-89,136-156`, `dynamic-tool-budget.test.ts:22-46` |
| 9 | stripHistoricalThinking (loại 100% thinking khối cũ trước khi gọi LLM) | ✅ Implemented *(SM grep đã sót — symbol TỒN TẠI)* | `transcript-compaction/thinking-stripper.ts:37-54`, `session-eviction-hook.ts:22-27,156` |
| 10 | Graceful Abort & Interrupted Turn Auto-Recovery | ✅ Implemented | `turn-executor.ts:102-132`, `session-turn-stream-loop.ts:36-58,171-204`, `interrupted-turn-summary.ts`, `batch-continuation-bridge.ts:106-147` |

**Tổng: 9/10 ✅ · 1/10 ⚠️ Partial (mục 6) · 0/10 ❌**

---

## 2. Chi tiết từng mục

### Mục 1 — Gap #1: Context Overflow Recovery — ✅ Implemented (1 sub-item ⚠️)

**Cơ chế bắt lỗi + parse + retry: đã wire đầy đủ.**

- Bắt lỗi: `adapter-session-turns.ts:384-394` — `isContextOverflowError()` nhận diện `exceed_context_size_error`, `exceeds the available context size`, và tổ hợp `400` + `context_length/context size/context window/maximum context length`:

```ts
// adapter-session-turns.ts:384-393
private isContextOverflowError(errMessage: string): boolean {
  return (
    errMessage.includes('exceed_context_size_error') ||
    errMessage.includes('exceeds the available context size') ||
    ((errMessage.includes('400') || errMessage.includes('status code 400')) && ...)
  );
}
```

- Parse context window: `adapter-session-turns.ts:396-413` — `parseContextOverflowNCtx()` với 3 regex: `n_ctx["\s:]+(\d+)`, `available context size ((\d+) tokens)`, `maximum context length is (\d+) tokens`; parse không được → fallback `16384`.
- Cập nhật nCtxDetected + thu hồi + retry: `adapter-session-turns.ts:331-348` — set `contextProbeState.detectedWindow`, `probeDone = true`, gọi callback `onContextWindowDetected`, **evict session host**, rồi retry `trySessionTurn(..., isRetry=true)`:

```ts
// adapter-session-turns.ts:331-348
const parsedNCtx = this.parseContextOverflowNCtx(errMessage) ?? 16384;
this.contextProbeState.detectedWindow = parsedNCtx;
this.contextProbeState.probeDone = true;
try { this.onContextWindowDetected?.(parsedNCtx); } catch { /* non-fatal */ }
evictSessionHost(this.workspaceRoot, originTabId);
return this.trySessionTurn(state, chatInput, ticketKey, role, timeoutMs, turnStreamId, originTabId, true);
```

- Wiring callback đến UI: `chat-panel-provider.ts:313-316` → `syncDetectedContextWindow` (`context-usage.ts:106`, DEFECT-CHAT16K-07) cập nhật `ContextUsageTracker.setMaxTokens` và đẩy `contextUpdate` lên webview — badge/meter hiển thị đúng nCtx ngay trong Turn 1.
- Test: `pi-workflow-adapter/__tests__/context-overflow-recovery.test.ts:92+` — verify full flow "catches HTTP 400 …, extracts 16384, updates probe state, evicts host, and retries turn successfully" + 2 biến thể lỗi khác.

**(1b) Fallback 16.384 cho local endpoint keyless — ✅.**

- `pi-gateway-provider.ts:28-29`: `LOCAL_DEFAULT_CONTEXT_WINDOW = 16384` (không phải 128.000 — 128k chỉ dành cho cloud gateway, dòng 29).
- `pi-gateway-provider.ts:32-59`: `isLocalEndpoint()` nhận diện provider `lmstudio|ollama|onnx`, port `:1234`/`:11434`, host `localhost|127.0.0.1|::1|0.0.0.0`; loại trừ cloud proxy `:20128`/`:8990`.
- `pi-gateway-provider.ts:75-83`: `contextWindowOf()` — khi `/v1/models` không khai báo window: local → **16384**, cloud → 128000.
- Bổ sung: `openai-provider.ts:34` — local server khởi tạo `contextWindowTokens = 0` (chưa detect, thay cho placeholder 8192/128000); probe async qua `detectLocalContextWindow` (`openai-model-detect.ts:87-106`) đọc `loaded_context_length / max_model_len / meta.n_ctx / --ctx-size`.

**(1c) Static prompt Turn 1 ≤ 8.500 tokens — ⚠️ Cơ chế có, con số 8.500 không tồn tại.**

- Cắt AGENTS.md: `session-host/agents-files-cap.ts:11-13,25-32` — `SMALL_TIER_MAX_BASE_AGENTS_TOKENS = 2000`, comment dòng 20: *"apply strict 16K small-tier ceiling so static baseline stays <= 9,000 tokens"*; bảo toàn dòng security (`NON_STRIPPABLE_RE`), đánh dấu `...[truncated to fit 16K static budget]`.
- Nén/prune tool schemas: `session-host/loadout.ts:128-133` — small tier chỉ giữ core + code-intel tools; `toolSchemaTokenCap(budget)` cap schema theo budget (`tool-loadout.ts`); escalation `min-loadout` hạ về base tools (`budget-gate.ts:23,92-100`).
- Static budget thực tế: `context-budget-resolver.ts:43-59` — với nCtx 16384, reserve 2000 (`mcp/context-budget.ts:2`), margin 8% (1.311) → usable 13.073 → `staticBudget = 70%` ≈ **9.151 tokens** (động theo `reserveOutput` gateway — 7.7K–9.1K). Comment trong code dùng mốc "≤ 9.000", test dùng mock 8500 (`budget-gate-escalation.test.ts:61-67`).
- **Kết luận sub-item:** cơ chế "cắt AGENTS.md + nén tool schemas + gate static" đã wire thật (`create-host.ts:75-113` → `runSessionBudgetGate`), nhưng không có hằng số 8.500 nào trong code — mục tiêu đạt bằng budget động ≈9.1K + các cap nhỏ hơn (AGENTS ≤ 2000, history ≤ 2800 với "static + history < 12.288", `session-eviction-hook.ts:30-48`). Đánh giá: ⚠️ khác biệt con số so với ticket, không phải thiếu chức năng.

---

### Mục 2 — Gap #2: Per-Step Thinking Budget & Word Repetition Monitor — ✅ Implemented

- **Reset thinking budget sau mỗi tool-call step:** `session-turn-stream-loop.ts:137-144` — trong callback `onToolEvent`: `totalToolCalls++; turnThinkingChars = 0; continuesLeft = maxContinues;` (reset mỗi tool event). Trần thinking: `thinking-budget-cap.ts:19-20` — `SMALL_TIER_MAX_THINKING_TOKENS = 1000` / `CHARS = 4000`; check tại dòng 154-159 của stream-loop (`isThinkingBudgetExceeded(turnThinkingChars, input)` — `input.nCtx` được truyền từ `adapter-session-turns.ts:281`). Vượt trần → abort + 1 continuation prompt "STOP prolonged internal monologue…" (`thinking-budget-cap.ts:58-103`).
- **Giám sát lặp chu kỳ (L ≥ 3, ngưỡng 5):** `assistant-repetition-monitor.ts:62` — `DEFAULT_WORD_CYCLE_MIN_REPEATS = 5`; dòng 78-84 — `findShortCycleUnit()`: unit có `fundamentalLength(unit) >= 3` → ngưỡng **5 lần**, unit 1–2 ký tự → ngưỡng 15 lần (tránh false-positive dấu câu).
- **Loại trừ `\n`:** `assistant-repetition-monitor.ts:40-50` — `isIgnoredCycle()`: unit toàn whitespace/newline bị bỏ qua; `isIgnoredBorder()` loại bỏ unit chỉ toàn ký tự kẻ khung và unit chứa `\n`.
- **Lọc "dòng rác dấu chấm":** hai tầng: (a) monitor — cycle 1–2 ký tự (VD `".\n"`, `". "`) cần 15 lần lặp liên tiếp mới trip (`assistant-repetition-monitor.ts:61`), không trip ở ngưỡng 5; (b) hiển thị — `extension/webview-assets/chat/chat-render.js:86-99` `S.normalizeAnswer()` strip dòng chấm/dấu hai chấm đứng một mình trong UI chat.
- **Export bảo tồn 100% dữ liệu gốc:** `chat-panel/conversation-export-render.ts:67-105` render verbatim (thinking block nguyên vẹn dòng 99-102, tool result không lọc); JSON export lossless (dòng 126-128). Test khẳng định bất biến: `conversation-export-render.test.ts:5-11` — *"Export layer MUST preserve 100% raw data verbatim (including any lone dots, colons, blank lines)"*; comment trong `chat-render.js` cũng ghi rõ *"The underlying data model (tab.messages) and conversation export retain 100% raw data"*.

---

### Mục 3 — Gap #3: Progressive Tool Output Compaction — ✅ Implemented

Compaction nhiều tầng chạy **trước mỗi LLM request** (progressive: eviction → prune → truncate), wire thật vào runtime:

- **Wiring session path:** `session-host/host-resources.ts:96-108` — `createSessionEvictionExtension(...)` đăng ký vào `DefaultResourceLoader.extensionFactories`; extension này hook sự kiện `context` của pi-coding-agent — chạy trước **mọi** LLM call (`session-eviction-hook.ts:177-197`).
- **Stage 1 — score-based eviction:** `transcript-compaction/evidence-compactor.ts:145-184` `evictToolResultsByScore()` — evict tool result cũ theo score, thay tombstone giữ `toolCallId`, exempt scratchpad/evidence/newest read.
- **Stage 2 — turn pruning:** `transcript-compaction/turn-pruner.ts` (`pruneOldestTurnsToFit`, gọi tại `evidence-compactor.ts:170`).
- **Stage 3 — head+tail truncation tool output lớn:** `transcript-compaction/active-tool-cap.ts:165-183` `capActiveToolResultsToFit()` — cắt head 65% + tail 25% kèm marker `...[truncated to fit 16K context budget]` cho tool result mới nhất khi vẫn vượt budget.
- **Bảo vệ small-tier bổ sung:** `session-eviction-hook.ts:44-48` — history budget bị cap 2.800 khi nCtx ≤ 16K (DEFECT-CHAT16K-08); `payload-max-tokens-floor.ts:71-103` — extension `before_provider_request` nâng `max_tokens` bị clamp xuống <1024 khi còn headroom.
- **Legacy/pi-provider path:** `pi-provider/pi-provider-base.ts:159-175` — `streamWithBudgetGate()` bọc SDK `streamFn`, gọi `governIntraTurnRequest()` (`intra-turn-budget-gate.ts:126-145`: proactive eviction >75% → FIFO compaction → REJECT `PiContextBudgetExceededError`) cho **mỗi** intra-turn request, với `nCtxDetected` từ probe.

Ghi chú: "compaction" ở đây là eviction/truncation deterministic (không tóm tắt bằng LLM) — đúng với thiết kế hiệu năng <1ms, phù hợp ngữ cảnh 16K.

---

### Mục 4 — Gap #4: Dynamic Tool Loadout Pruning — ✅ Implemented (⚠️ discrepancy tên file)

- **Ưu tiên Code-Intel/Memory tools khi ≤16K:** `session-host/loadout.ts:128-137` — comment `DEFECT-CHAT16K-04`:

```ts
// loadout.ts:130-133
const smallTierPinned = isSmallTier || (hasEnginePin && budget.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD);
const bridgeTools = smallTierPinned
  ? allBridgeTools.filter((t) => isCoreEngineTool(t.name) || SMALL_TIER_CODE_INTEL_TOOL_SET.has(t.name))
  : allBridgeTools;
```

- `pi-agent/tool-loadout.ts:30-37` — `SMALL_TIER_CODE_INTEL_TOOLS` gồm đúng **`mem_search`, `get_curated_context`, `code_search`** (dòng 32-34), giữ trong non-negotiable set ở mọi role (dòng 127-154); discovery/MCP pool bị rỗng trên small tier (dòng 135-137) → schema dư thừa bị cắt.
- Wiring: `create-host.ts:90` → `buildSessionLoadout(budget, opts, ...)` → allowlist session thật (`create-host.ts:135,140-144`). Test: `session-host/__tests__/small-tier-code-intel-loadout.test.ts`.
- **⚠️ Discrepancy (ghi nhận theo yêu cầu):** ticket ghi file `dynamic-budget-calculator.ts` — file này **KHÔNG tồn tại** trong `extension/src` (glob 0 kết quả). Implementation thực tế của logic budget động nằm ở `session-host/dynamic-tool-budget.ts` (dùng cho mục 8), còn phần pruning loadout nằm ở `session-host/loadout.ts` + `pi-agent/tool-loadout.ts`. → Cần sửa tên file trong ticket description (documentation-only, không ảnh hưởng chức năng).

---

### Mục 5 — Gap #5: Sub-Agent/Peer Context Governance — ✅ Implemented

- **Fallback 16.384 cho peer local LLM:** `peer/session-gateway.ts:56-76` — đúng comment "Enforces local 16,384 token fallback for local LLMs to prevent exceed_context_size_error":

```ts
// session-gateway.ts:62-65
const detectedNCtx = req.nCtxDetected ?? ctx.nCtxDetected;
const resolvedNCtx = detectedNCtx !== undefined
  ? detectedNCtx
  : (isLocal ? 16384 : undefined);
```

- Wiring: `sessionHostGateway.ensureSessionHost` (dòng 78-84) merge context vào MỌI peer session request → `ensureSessionHost` → `createHost` → `resolveSessionGovernance` (`governance.ts:37-43`) sinh `ContextBudget` với nCtx=16384 → toàn bộ budget gate + eviction + intra-turn gate áp lên peer worker y như user session.
- **Registry peer spawn:** `peer/tab-tools.ts:135-139` — `const nCtxDetected = local ? 16384 : ctx?.nCtxDetected;` gắn vào entry tab mới spawn (worker song song cũng nhận).
- **Chặn prompt vượt trần:** budget gate REJECT với `PiContextBudgetExceededError` (`budget-gate.ts:103-111`, `intra-turn-budget-gate.ts:158-174`) — provider không bao giờ nhận prompt vượt trần; peer anti-loop/rate guards riêng tại `peer/guards.ts` (không phải budget, nhưng bổ trợ vòng lặp).
- Test: `peer/__tests__/session-gateway-context.test.ts:96` — *"GATEWAY-05: local LLM (lmstudio/localhost) without explicit nCtxDetected falls back to 16384"*.

---

### Mục 6 — Accumulative Evidence Map-Reduce — ⚠️ Partial

**Phần đã implement (hạ tầng đầy đủ):**

- **Store RAM + đĩa:** `session-host/session-evidence-store.ts:22-107` — records in-memory + persistence: `storagePath = {workspaceRoot}/.pi/sessions/{sessionId}/evidence-store.json` (dòng 32), `loadFromDisk()` khi khởi tạo (37-55), `saveToDisk()` sau mỗi `addEvidence` (57-67).
- **TÁCH BIỆT với scratchpad eviction — có:** `session-eviction-hook.ts:148-152` — `getExemptEvidenceIds(sessionId, workspaceRoot)` merge vào `exemptEvidenceIds` trước khi `evictToolResultsByScore` chạy → dọn context KHÔNG mất bằng chứng đã ghi; `evidence-compactor.ts:86-94` cũng exempt `evidenceIds` gắn trên toolResult.
- **Phục vụ Final Synthesis Pass — có:** `batch-continuation-bridge.ts:80-96` `prepareFinalSynthesisPrompt()` đọc toàn bộ evidence store → `buildFinalSynthesisPrompt(records)` (`final-synthesis-reviewer.ts:25-35` — prompt "trung thực, đầy đủ 100% không bỏ sót và không bịa đặt"); `interrupted-turn-summary.ts:67-86` dùng cùng store cho auto-summary; batch prompt kế tiếp cũng nhúng evidence (`prepareNextBatchPrompt`, 59-78).
- **Session isolation:** `session-evidence-store.ts:88-91` — `getEvidence()` lọc `r.sessionId === this.sessionId` (cứng trong record, không trộn giữa session — test `session-evidence-purge.test.ts:37-63`).

**⚠️ Hai điểm chưa khớp claim trong ticket:**

1. **Đường đĩa khác mô tả:** ticket ghi `.kiro-evidence/{sessionId}.json`; code dùng **`.pi/sessions/{sessionId}/evidence-store.json`** (`session-evidence-store.ts:32`, `session-evidence-purge.ts:14`). Cơ chế tương đương (JSON per-session trong workspace) nhưng path khác — cần cập nhật ticket/docs.
2. **Call site ghi bằng chứng duy nhất trong production code là batch checkpoint:** grep toàn `extension/src` cho `addEvidence` — production chỉ có `dynamic-tool-budget.ts:128-147` (`recordBatchCheckpointEvidence`, ghi khi guard trip TOOL_BUDGET/TOKEN_HEADROOM). **Không có auto-capture** compiler error / test failure từ tool result trong turn thường (các call site khác đều là test). Hệ quả: kho bằng chứng chỉ tích lũy khi checkpoint trip, nên Final Synthesis chỉ "đầy đủ 100%" nếu turn đã đi qua ít nhất một checkpoint — đây là điểm giảm hiệu lực của thiết kế Map-Reduce.

**Verdict: ⚠️ Partial** — hạ tầng store/purge/exempt/synthesis hoàn chỉnh và wired, nhưng (a) path đĩa lệch claim, (b) nguồn ghi evidence còn hẹp (chỉ checkpoint trips).

---

### Mục 7 — Session Isolation & Lifecycle Purge — ✅ Implemented

- **Cô lập theo sessionId:** class khóa `sessionId` readonly (`session-evidence-store.ts:28`), filter nghiêm ngặt trong `getEvidence` (dòng 89), registry `Map<sessionId, store>` (dòng 109-117).
- **Xóa sạch khi disposeSession / clear chat:**
  - `adapter-core.ts:411-415` — `clearChat(tabId)`: `await purgeSessionEvidence(tabId, this.workspaceRoot, this.mcpBridge)` (xóa RAM + đĩa + KB entries có tag `session:{id}`).
  - `adapter-core.ts:418-432` — `dispose()`: purge tab active + purge toàn bộ tab còn trong `activeAgents`.
  - Các điểm purge khác: `chat-panel/message-handler.ts:130` (đóng tab), `conversation-manager.ts:157`, `chat/slash-commands/handlers/NewCommand.ts:40` (lệnh New/clear), `peer/tab-tools.ts:258,429,459` (peer worker headless bị purge ngay sau khi trả kết quả — "free 100% disk and RAM").
- **GC TTL 24h khi khởi động:** `session-evidence-purge.ts:9` — `DEFAULT_EVIDENCE_MAX_AGE_MS = 24 * 60 * 60 * 1000`; `cleanupExpiredEvidenceStores()` (74-99) quét `.pi/sessions/`, xoá dir cũ hơn 24h theo `mtime`. Call sites khởi động: **`adapter-core.ts:121`** (constructor adapter — khi extension tạo engine) và **`create-host.ts:68`** (mỗi lần tạo host mới). Test: `session-evidence-purge.test.ts:138` (dùng đúng TTL 24h).

---

### Mục 8 — Dual-Trigger Dynamic Threshold — ✅ Implemented

- **Không còn hard-code 25:** hằng 25 chỉ còn là **fallback** khi thiếu budget info (`dynamic-tool-budget.ts:11-12,77`); runtime luôn nhận `budget` từ `createSessionPromptTurn` → `promptSession` → `createRepetitiveToolCallGuard({ budget, usableTokens })` (`turn-executor.ts:168-173`).
- **Ngưỡng co giãn theo nCtx:** `dynamic-tool-budget.ts:40-65,74-85` — `resolveDynamicToolBudget()`: 16K → `floor(8750/350)` = **25**; 32K → `floor(16000/350)` ≈ **45**; 64K → `floor(28000/350)` = **80**; ≥128K → `floor(60000/350)` clamp **150** (`clampToolBudget` min 20/max 150). Test khớp từng mốc: `dynamic-tool-budget.test.ts:22-46` (`{ nCtx: 16384 }` → 25, `32768` → 45, `65536` → 80, `128000` → 150).
- **Trigger kép — maxToolCalls HOẶC 70% usable:** `repetitive-tool-call-guard.ts`:
  - 70% headroom: dòng 63 (`DEFAULT_TOKEN_HEADROOM_RATIO = 0.70`) + `checkTokenHeadroom()` (83-89) — trip `TOKEN_HEADROOM_REACHED_MESSAGE` khi `usedTokens / usableBudget >= 0.70`; đếm token gồm args + result + text delta (139, 152, 158-164).
  - maxToolCalls: `observeStart/observeEnd` (136-156) — trip `TOOL_BUDGET_REACHED` khi `totalToolCallsInTurn >= maxCalls` (dynamic).
  - Cả hai trigger đều đánh dấu `batchBudgetReached = true` + ghi bằng chứng checkpoint (66-81) và abort session êm (dòng 80).
- Thông điệp trip: `dynamic-tool-budget.ts:16-20` (`TOOL_BUDGET_REACHED_MESSAGE`, `TOKEN_HEADROOM_REACHED_MESSAGE`) — đúng chuỗi mà stream-loop/dot UI nhận diện (`session-turn-stream-loop.ts:66-70`, `batch-continuation-bridge.ts:23-33`).

---

### Mục 9 — stripHistoricalThinking — ✅ Implemented (SM grep đã sót symbol)

- **Symbol tồn tại chính xác với tên này:** `transcript-compaction/thinking-stripper.ts:37-54` — `stripHistoricalThinkingWithCount()` + `stripHistoricalThinking()`; xóa **100%** block `{ type: 'thinking' }` khỏi mọi assistant message (filter toàn bộ content, giữ text + toolCall; assistant chỉ toàn thinking → thay bằng text rỗng dòng 28).
- **Được wire vào runtime flow (quan trọng):** `session-host/session-eviction-hook.ts:22-27` re-export; `applySessionContextEviction()` gọi `stripHistoricalThinkingWithCount(result.messages)` ở **mọi nhánh** — dòng 156 (sau eviction), dòng 144 (khi không budget), dòng 168 (khi lỗi, fail-open vẫn strip). Extension này chạy trước mọi LLM call (xem mục 3) → lịch sử gửi lên LLM luôn không còn thinking cũ.
- Lý do SM grep không thấy: symbol nằm ở file `thinking-stripper.ts` (thư mục `transcript-compaction/`) chứ không ở các file được liệt kê trong checklist; grep theo đúng chữ "stripHistoricalThinking" trả về `session-eviction-hook.ts:22-23,27` + `thinking-stripper.ts`.
- Test: `transcript-compaction/__tests__/thinking-stripper.test.ts` (giữ string content/message không có thinking nguyên vẹn — dòng 69).

---

### Mục 10 — Graceful Abort & Interrupted Turn Auto-Recovery — ✅ Implemented

- **Bắt êm AbortError:** `turn-executor.ts:102-111` `isAbortError()` (DOMException/`ABORT_ERR`/message /abort/i) + `handlePromptAbort()` (113-132): khi abort/guard trip → **return true** (settled, không throw) với `collector.text += ⚠️ <tripMessage>`, `stopReason = 'batch-budget-reached' | 'circuit-breaker' | 'aborted'`; gọi tại `promptSession` catch (dòng 182-184). `prompt-error.ts:68` — `stopReason === 'aborted'` → **không** sinh lỗi.
- **Stream-loop bắt AbortError do TOKEN_HEADROOM_REACHED / TOOL_BUDGET_REACHED:** `session-turn-stream-loop.ts:60-91` `checkBatchBudgetOrHeadroomTrip()` (nhận diện từ error message HOẶC từ evidence records — dòng 72-89); dòng 171-189: abort + tripped → tạo result tổng hợp thay vì văng exception; khi không có work đáng kể mới `throw err` (dòng 187). Test: `session-turn-stream-loop.test.ts:474` (*"handles AbortError gracefully when TOKEN_HEADROOM_REACHED occurs and completes synthesis pass"*).
- **Tự chuyển Final Synthesis Pass:** `batch-continuation-bridge.ts:106-147` `tryAdvanceBatchOrSynthesis()` — khi `isBatchBudgetReachedResult`/`isTokenHeadroomReachedResult` → emit notice + `prepareFinalSynthesisPrompt()` từ evidence store (dòng 134-145); được gọi mỗi vòng loop (dòng 235-251).
- **Không còn "(The model returned no output for this turn.)":** grep toàn `extension/src` — chuỗi này **không tồn tại** (chỉ còn "(no output)" cho tool result rỗng trong export, `conversation-export-render.ts:80` — vô hại).
- **Fallback Auto-Summary khi LLM cạn context:** `session-turn-stream-loop.ts:47-58` `isContextExhaustionError()` (exceed_context_size/context_window_exceeded/maximum context length/prompt is too long/token limit); dòng 190-204: lỗi cạn context sau khi có work → break với `stopReason: 'circuit-breaker'` → `maybeRecoverInterruptedTurn` (dòng 273-285) → `interrupted-turn-summary.ts:136-165` `attemptInterruptedTurnSummary()`: prompt synthesis từ `buildFinalSynthesisPrompt(records)` (evidence store); nếu LLM vẫn lỗi → `buildInterruptedFallbackMarkdown()` (88-109) **trích bảng bằng chứng từ SessionEvidenceStore** (`formatEvidenceList`) + emit token → user luôn nhận báo cáo. Test: `session-turn-stream-loop.test.ts:522` (*"generates markdown summary from SessionEvidenceStore when LLM cannot respond"*).
- **create-host.ts:** abort pipeline đặt tại `create-host.ts:157` — `abort: async () => { try { await session.abort?.(); } catch { /* best-effort */ } }` (bắt êm, không văng).

---

## 3. Discrepancies & ghi nhận tổng hợp

| # | Loại | Chi tiết | Ảnh hưởng | Khuyến nghị |
|---|------|----------|-----------|-------------|
| D-1 | Documentation | Ticket ghi `dynamic-budget-calculator.ts` — file **không tồn tại**; implementation thật là `session-host/dynamic-tool-budget.ts` (+ `loadout.ts` cho pruning) | Không (chỉ sai tên trong mô tả) | Sửa ticket description |
| D-2 | Documentation | Ticket ghi bằng chứng lưu tại `.kiro-evidence/{sessionId}.json`; code dùng `.pi/sessions/{sessionId}/evidence-store.json` | Không (cơ chế tương đương) | Sửa ticket/docs |
| D-3 | Thiết kế (functional gap nhỏ) | `addEvidence` trong production chỉ được gọi tại batch checkpoint trips (`dynamic-tool-budget.ts:138`); không có auto-capture compiler error/test failure từ tool result trong turn thường | Final Synthesis có thể thiếu bằng chứng nếu turn chưa chạm checkpoint nào | Cân nhắc hook ghi evidence tại `tool_execution_end` khi result khớp mẫu lỗi (follow-up ticket) |
| D-4 | Số liệu | "Static prompt Turn 1 ≤ 8.500 tokens" — không có hằng 8.500; thực tế là staticBudget động ≈9.151 (16K, reserve 2000) + các cap nhỏ hơn (AGENTS ≤2000, history ≤2800, baseline ≤9.000) | Không (gate vẫn chặn vượt trần) | Cập nhật con số trong ticket cho khớp BR-01/BR-03 |
| D-5 | Ghi nhận dương | `stripHistoricalThinking` — SM grep báo "chưa thấy symbol" là **sai**; symbol tồn tại và đã wire (`thinking-stripper.ts` + `session-eviction-hook.ts`) | Không | Cập nhật kết luận scan của SM |

---

## 4. Kết luận

**✅ IMPLEMENT XONG** ở mức kiến trúc: **9/10 mục Implemented đầy đủ với wiring runtime thật** (có call sites, extension hooks, event subscriptions — không phải dead code/stub), **1/10 mục (mục 6 — Evidence Map-Reduce) ở mức Partial**: hạ tầng store + TTL purge + exemption + Final Synthesis Pass hoàn chỉnh, nhưng nguồn ghi bằng chứng trong turn thường còn hạn chế (chỉ checkpoint trips) và path đĩa lệch mô tả ticket.

**Danh sách items missing/partial cần xử lý tiếp:**

- ⚠️ **Mục 6 (Partial):** bổ sung auto-capture evidence từ tool results (D-3) — khuyến nghị tạo follow-up ticket.
- ⚠️ **Sub-item mục 1 (Turn 1 ≤ 8.500):** cơ chế có, số liệu lệch (D-4) — documentation fix.
- 📝 **D-1, D-2:** sửa ticket description (tên file, path đĩa) — không cần code change.
- ✅ **D-5:** xác nhận `stripHistoricalThinking` đã implemented — cập nhật scan của SM.

Không phát hiện stub/TODO/dead code trong phạm vi 10 mục. Không có mục nào ❌ Missing.
