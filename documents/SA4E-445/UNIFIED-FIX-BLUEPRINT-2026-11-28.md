# SA4E-445 — Unified Fix Blueprint (SDLC Chat Multi-Agent Orchestration & Codebase Bugs)

**Ngày lập:** 2026-11-28  
**Phạm vi:** Tổng hợp đầy đủ từ phân tích trực tiếp 20 tab của `SDLC Chat` (`ide_current_chatListTabs` / `ide_current_chatGetTab`), đối chiếu với `UAT-SESSION-2026-11-26-ANALYSIS.md`, `UAT-BASELINE-2026-11-28.md`, và kiểm chứng 100% trên source code hiện tại.  
**Mục tiêu:** Tài liệu hướng dẫn thực thi (drop-in implementation spec) để AI Developer sửa toàn bộ lỗi mà **không cần tốn token khảo sát lại từ đầu**.

---

## 0. Quy tắc bắt buộc khi sửa code (Repo Constraints)

1. **SOLID & Size Limits**:
   - Mỗi file **≤ 200 dòng** (tính cả comment/import). Nếu file gần chạm 200 dòng, phải tách helper sang file riêng.
   - Mỗi hàm **≤ 20 dòng** thân hàm.
   - Model/Type/Schema tách riêng khi cần.
2. **No Workarounds**: Sửa đúng root cause tại các file được chỉ định bên dưới.
3. **Không `git stash` / `git checkout` / `git reset`**: Working tree hiện đang chứa các thay đổi chưa commit của `SA4E-445`. Chỉ sửa trực tiếp trên code hiện tại.
4. **Kiểm chứng sau khi sửa**:
   - TypeScript compile: `cd extension && npx tsc -p ./ --noEmit` (và `cd backend && npx tsc -p ./ --noEmit` nếu sửa backend).
   - Unit tests: `cd extension && npx vitest run src/pi-workflow`.

---

## PHẦN A — 10 Nhóm Giải Pháp Cho Hệ Thống Multi-Agent (`extension/src/`)

### Giải pháp A1 (Fix `S1` + `L3` một phần + `L4` một phần): Tắt Auto-Chunking cho Peer Worker Turn, Sửa `runChunkedTurn` mất `toolCalls` & Khử nhân đôi Prompt

#### Root Cause đã xác minh
1. **Nhân đôi Prompt (`4.678 chars = 1.170 tokens > 1.024`)**:
   - `delegation-specs.ts` tạo brief đã gắn `WORKER_TOOL_GUIDANCE` (`MANDATORY TOOL ORDER`) + `WORKER_REPORT_PROTOCOL`.
   - Khi gửi qua `dispatch.ts` → `wrapPeerTaskPrompt` (`extension/src/pi-workflow/peer/envelope.ts:71-85`), hàm này lại nối thêm `WORKER_TOOL_GUIDANCE` và `WORKER_REPORT_PROTOCOL` lần thứ 2.
   - Kết quả: Chuỗi `wrapped` truyền vào `host.promptTurn(wrapped)` dài `4.678 chars` (`estimateTokens = 1.170 > 1.024`).
2. **`shouldAutoChunk('small', 1170)` cắt Turn 1 của Worker thành 2 chunk**:
   - Tại `extension/src/pi-workflow/session-host/turn-executor.ts:81-84`, `shouldAutoChunk` kích hoạt cho cả `turnOrigin === 'peer'`.
   - Worker chạy **Chunk 1** (`3.506 chars`, 38 tool calls, xuất báo cáo thật), rồi ngay lập tức bị ép chạy tiếp **Chunk 2** (`1.170 chars` bắt đầu bằng `"--- EXECUTE NOW..."`, 21 tool calls, xuất báo cáo lần 2).
3. **`runChunkedTurn` nuốt báo cáo thật và xóa sạch `toolCalls: []`**:
   - Tại `extension/src/pi-workflow/session-host/turn-executor.ts:111-123`:
     - Không kiểm tra `this.deps.stopped()` giữa các chunk.
     - Không gom `toolCalls` từ các chunk mà trả cứng `toolCalls: []` ở dòng 122 (khiến `recordWorkerFiles` nhận mảng rỗng → `filesCovered: 0` cho 4/4 worker sống!).
     - Bước synthesis gọi `this.runSingleTurn(synthText, undefined, turnOrigin)`: khi bị watchdog abort hoặc model hết budget trả về rỗng, `extractAssistantText(...) || synthText` fallback về chính `synthText` (`"Synthesize the following parts into a coherent final answer:\n\n[Part 1]..."`), ghi đè lên báo cáo thật!

#### Cách sửa chi tiết

**1. File `extension/src/pi-workflow/peer/envelope.ts` (Dòng 71–85):**
Kiểm tra xem `message` đã chứa `MANDATORY TOOL ORDER` / `WORKER REPORT PROTOCOL` chưa trước khi nối thêm:
```ts
export function wrapPeerTaskPrompt(header: PeerPromptEnvelope, message: string, coordinatorId?: string): string {
  const hasGuidance = message.includes('MANDATORY TOOL ORDER:');
  const hasProtocol = message.includes('WORKER REPORT PROTOCOL');
  const guidanceSuffix = hasGuidance ? '' : ` ${WORKER_TOOL_GUIDANCE}`;
  return [
    TASK_HEADER_PREFIX,
    `from coordinator tab: ${header.fromTabId} | agent: ${header.fromAgentName} | role: ${header.fromRole}`,
    `taskId: ${header.taskId} | sent: ${header.sentAt}`,
    'You are a sub-agent spawned to do this. Execute it NOW using your tools, then report',
    'concrete findings (file:line) IN ENGLISH — your reply is an internal protocol artifact, the coordinator localises it. ' +
    'Do NOT stop at a plan.' + guidanceSuffix,
    ...(hasProtocol ? [] : [WORKER_REPORT_PROTOCOL]),
    ...(coordinatorId ? [coordinatorLine(coordinatorId)] : []),
    TASK_BEGIN_MARKER,
    message,
    TASK_END_MARKER,
  ].join('\n');
}
```

**2. File `extension/src/pi-workflow/session-host/turn-executor.ts` (Dòng 80–123):**
- Không bao giờ chạy `shouldAutoChunk` khi `turnOrigin === 'peer'` (vì peer worker đã có `runWorkerWorkLoop` điều phối vòng lặp riêng).
- Trong `runChunkedTurn`: gom toàn bộ `allToolCalls`, kiểm tra `this.deps.stopped()` trước mỗi chunk và trước bước synthesis, và nếu `synthOut` rỗng hoặc bị lỗi thì fallback về `results.join('\n\n')` (tức nội dung thật của các chunk) chứ **tuyệt đối không** fallback về `synthText`!
```ts
    const promptTokens = estimateTokens(text);
    if (turnOrigin !== 'peer' && shouldAutoChunk(this.deps.governance.tier, promptTokens, DEFAULT_AUTO_CHUNK_CONFIG) && !images?.length) {
      return await this.runChunkedTurn(text, turnOrigin);
    }
```
Và sửa `runChunkedTurn`:
```ts
  private async runChunkedTurn(text: string, turnOrigin: 'user' | 'peer'): Promise<PromptTurnResult> {
    const chunks = splitByNaturalBoundaries(text, DEFAULT_AUTO_CHUNK_CONFIG.maxTokensPerChunk * 4);
    if (chunks.length <= 1) return await this.runSingleTurn(text, undefined, turnOrigin);
    const results: string[] = [];
    const allToolCalls: PromptTurnResult['toolCalls'] = [];
    for (let i = 0; i < chunks.length; i++) {
      if (this.deps.stopped()) break;
      const chunkPrompt = `[Part ${i + 1}/${chunks.length}] Process this section and summarize key findings:\n\n${chunks[i]}`;
      const res = await this.runSingleTurn(chunkPrompt, undefined, turnOrigin);
      allToolCalls.push(...res.toolCalls);
      if (res.text.trim()) results.push(`[Part ${i + 1}]\n${res.text}`);
    }
    if (results.length === 0) return { text: '', toolCalls: allToolCalls };
    if (results.length === 1 || this.deps.stopped()) return { text: results.join('\n\n'), toolCalls: allToolCalls };
    const synthPrompt = `Synthesize the following parts into a coherent final answer:\n\n${results.join('\n\n')}`;
    await this.runSingleTurn(synthPrompt, undefined, turnOrigin);
    const synthOut = extractAssistantText(this.deps.session.messages).trim();
    return { text: synthOut || results.join('\n\n'), toolCalls: allToolCalls };
  }
```

---

### Giải pháp A2 (Fix `C1`, `C2`, `L2`, `L5`): Không gắn `withWorkerWatchdog` lên Tab Coordinator, Cập nhật `markDead` tức thời, và Bảo toàn Findings khi Worker chạm `workMs`

#### Root Cause đã xác minh
1. **Tại sao Coordinator tab `511de182` bị giết lúc `07:41:14` (`WORKER_BUDGET_EXCEEDED`) và `08:01:15` (`WORKER_TIMEOUT`)?**
   - Khi worker trễ (`bc4c4dcf` lúc `07:19:14` và `f5bca46c` lúc `07:32:45`) kết thúc trong `extension/src/pi-workflow/peer/expired-worker-collector.ts:47-50`, hàm `notifyCoordinator` gọi:
     `c.bus.send(c.workerTabId, c.callerTabId, formatLateWorkerNotice(c, text, kbId), 'async', 'agent')`
   - Lệnh này tạo một **inbound peer task chạy trên chính tab Coordinator (`511de182`)**.
   - Tại `extension/src/pi-workflow/peer/dispatch-turn-execute.ts:12-14`, hàm `executeTurn` bọc **mọi** peer turn trong `withWorkerWatchdog` mà không kiểm tra `ctx.peer.spawnedByPeer`.
   - Lúc `07:19:14`, Coordinator đang bận chạy Wave 2 nên inbound turn chờ ở mutex `inFlight` (`turn-executor.ts:95`), nhưng đồng hồ `startedAt` của `withWorkerWatchdog` đã đếm từ `07:19:14`. Đúng 22 phút sau (`07:41:14`), watchdog bắn `WORKER_BUDGET_EXCEEDED` và gọi `abortWorkerHost('511de182')`, **giết chết chính Coordinator**!
2. **Tại sao `peer_agents` báo `running / alive=true` suốt 18 phút sau khi worker đã bị watchdog kill (`L2`)?**
   - Tại `extension/src/pi-workflow/peer/worker-watchdog-race.ts:76-82`, hàm `fire()` gọi `markPeerStopped(opts.tabId, reason)` và `abortWorkerHost(opts.tabId)`, nhưng **không** gọi `getAgentRuns().markDead(opts.tabId, reason)`.
3. **Tại sao `a4efe66c` bị mất toàn bộ findings khi chạm mốc 22 phút trong lúc đang synthesize (`L5`)?**
   - Tại `extension/src/pi-workflow/peer/worker-work-loop-run.ts:44-57`, khi `runWorkerWorkLoop` bị reject bởi `WorkerTimeoutError` ở bước `maybeSynthesize` hoặc iteration 2+, toàn bộ `first.text` / `acc.texts` đã thu thập từ các iteration trước bị vứt bỏ khi exception văng ra khỏi `runWorkerWorkLoop`.

#### Cách sửa chi tiết

**1. File `extension/src/pi-workflow/peer/dispatch-turn-execute.ts` (Dòng 11–16):**
Chỉ gắn `withWorkerWatchdog` nếu tab nhận task thực sự là một spawned worker (`ctx.peer.spawnedByPeer === true`):
```ts
export async function executeTurn(ctx: TurnContext, wrapped: string): Promise<PromptTurnResult> {
  if (!ctx.peer.spawnedByPeer) {
    return await runTurn(ctx, wrapped);
  }
  return await withWorkerWatchdog(
    { tabId: ctx.peer.tabId, taskId: ctx.task.taskId, bus: ctx.bus, activity: ctx.activity },
    () => runTurn(ctx, wrapped),
  );
}
```

**2. File `extension/src/pi-workflow/peer/expired-worker-collector.ts` (Dòng 46–55):**
Trong `notifyCoordinator`, đã có sẵn `c.bus.emit('peer:progress', ...)` để báo tiến độ mà không tạo peer turn mới làm nghẽn/giết Coordinator. Nếu Coordinator đang busy (`c.bus.deps.registry.getEntry(c.callerTabId)?.status === 'busy'`), **chỉ emit `peer:progress`** (vì kết quả đã được `storeWorkerFindings` lưu vào `worker-findings-index.json` và sẽ tự động được `recallWorkerFindings` nạp vào turn kế tiếp của Coordinator!):
```ts
async function notifyCoordinator(c: ExpiredWorkerContinuation, text: string, kbId: string | undefined): Promise<void> {
  emitProgress(c, kbId ? `[late worker ${c.role} completed → KB #${kbId}]` : `[late worker ${c.role} completed]`);
  const caller = c.bus.deps.registry.getEntry(c.callerTabId);
  if (caller?.status === 'busy') return;
  try {
    await c.bus.send(c.workerTabId, c.callerTabId, formatLateWorkerNotice(c, text, kbId), 'async', 'agent');
  } catch { /* best-effort */ }
}
```

**3. File `extension/src/pi-workflow/peer/worker-watchdog-race.ts` (Dòng 76–82):**
Import `getAgentRuns` từ `./agent-runs.js` và gọi `getAgentRuns().markDead(opts.tabId, reason)` ngay trong `fire()`:
```ts
    const fire = (code: 'WORKER_IDLE_TIMEOUT' | 'WORKER_BUDGET_EXCEEDED', budgetMs: number, reason: string) => {
      if (settled) return;
      settled = true;
      markPeerStopped(opts.tabId, reason);
      getAgentRuns().markDead(opts.tabId, `${code}: ${reason}`);
      void abortWorkerHost(opts.tabId);
      emitWatchdogProgress(opts, `${code} (${budgetMs}ms)`);
      reject(new WorkerTimeoutError(opts.tabId, opts.taskId, budgetMs, code));
    };
```

**4. File `extension/src/pi-workflow/peer/worker-work-loop-run.ts` (Dòng 35–60):**
Bọc `iterate` và `maybeSynthesize` bằng `try / catch` để nếu worker bị watchdog cắt ở iteration 2+ hoặc trong lúc đang `maybeSynthesize` mà `acc` đã có findings/toolCalls từ iteration trước, trả về kết quả đã gom được (`mergeLoopResult(acc, '')`) thay vì văng lỗi làm mất trắng công sức của worker:
```ts
export async function runWorkerWorkLoop(
  host: PeerSessionTurnExecutor,
  initialPrompt: string,
  opts: WorkLoopOptions,
): Promise<PromptTurnResult> {
  const budget = resolveLoopBudget(opts);
  const startedAt = (opts.now ?? Date.now)();
  const first = await host.promptTurn(initialPrompt, opts.images, 'peer');
  if (opts.skipLoop) return first;
  const acc: LoopAcc = {
    texts: first.text.trim() ? [first.text] : [],
    toolCalls: [...first.toolCalls],
    files: collectReadPaths(first.toolCalls),
  };
  let finalReply = first.text;
  try {
    finalReply = await iterate(host, acc, first.text, budget, opts, startedAt);
    const synthesized = await maybeSynthesize(host, acc, finalReply, opts);
    return mergeLoopResult(acc, synthesized);
  } catch (err) {
    if (acc.texts.length > 0 || acc.toolCalls.length > 0) {
      return mergeLoopResult(acc, finalReply);
    }
    throw err;
  }
}
```

---

### Giải pháp A3 (Fix Issue `A1`): Chặn `TempKbCompactionStore` làm bẩn `worker-findings-index.json`

#### Root Cause đã xác minh
- Tại `extension/src/pi-workflow/transcript-compaction/temp-kb-compaction-store.ts:128-137`, hàm `mirrorToBackendKb` gọi `appendWorkerFindingsIndex` với `role: 'compactor', scope: 'temp-kb:thinking' | 'temp-kb:tool_result'`.
- Khi `recallWorkerFindings` đọc `.pi/worker-findings-index.json` (`extension/src/pi-workflow/peer/worker-findings-recall-target.ts:13`), nó không lọc bỏ `role === 'compactor'`, khiến các mảnh `[THINKING DIGEST]` và tool output nháp của chính SM bị bơm ngược vào block `[WORKER FINDINGS FROM KB]` với nhãn `compactor (temp-kb:thinking)`.

#### Cách sửa chi tiết

**1. File `extension/src/pi-workflow/transcript-compaction/temp-kb-compaction-store.ts` (Dòng 120–138):**
Xóa lời gọi `appendWorkerFindingsIndex` khỏi `mirrorToBackendKb` (vẫn giữ `ingestTextToKb` để lưu vào backend memory với `source: temp-kb/${tabId}/${entry.id}`, nhưng **tuyệt đối không** ghi vào `worker-findings-index.json` vốn chỉ dành cho báo cáo của peer worker):
```ts
  private mirrorToBackendKb(entry: TempKbEntry): void {
    const ws = this.workspaceRoot;
    if (!ws) return;
    const tabId = this.sessionKey || 'unknown';
    void ingestTextToKb({
      text: entry.fullText,
      source: `temp-kb/${tabId}/${entry.id}`,
      tags: ['temp-kb', entry.kind, tabId],
    });
  }
```

**2. File `extension/src/pi-workflow/peer/worker-findings-recall-target.ts` (Dòng 11–18):**
Lọc bỏ mọi entry rác có `role === 'compactor'` hoặc `scope.startsWith('temp-kb:')` đã lỡ tồn tại trong file `.pi/worker-findings-index.json` trên đĩa:
```ts
export function targetEntries(
  ws: string, callerTabId: string, round: number | undefined, maxEntries: number,
): WorkerFindingIndexEntry[] {
  const entries = readWorkerFindingsIndex(ws).filter(
    (e) => e.role !== 'compactor' && !e.scope.startsWith('temp-kb:'),
  );
  const forCaller = entries.filter((e) => e.parentTabId === callerTabId);
  const pool = forCaller.length > 0 ? forCaller : entries;
  const byRound = round !== undefined ? pool.filter((e) => e.round === round) : pool;
  const chosen = byRound.length > 0 ? byRound : pool;
  return chosen.slice(-maxEntries);
}
```

---

### Giải pháp A4 (Fix Issue `A4` & `C4`): Công nhận `FINDINGS: 0` là hợp lệ (không gán `GAP_NO_STRUCTURED_FINDING`) & Chống trùng KB Source `#642058` khi `scope` rỗng

#### Root Cause đã xác minh
1. Tại `extension/src/pi-workflow/peer/worker-findings-kb-ingest.ts:88`, hàm `storeWorkerFindingsInKb` kiểm tra:
   `if (!hasStructuredFinding(text)) return GAP_NO_STRUCTURED_FINDING;`
   mà quên kiểm tra `hasNegativeConclusion(text)` (đã định nghĩa sẵn trong `worker-report-shape.ts:45-47` cho mẫu `FINDINGS:\s*0\b`). Do đó báo cáo chuẩn của `bc4c4dcf` (`FINDINGS: 0 (no concrete bugs verified in scope)`) bị đánh dấu sai thành `GAP — worker reply contains no structured finding`.
2. Tại `extension/src/pi-workflow/peer/worker-findings-kb-ingest.ts:38-42`, `workerFindingSource(input)` tạo đường dẫn `worker-findings/${parentTabId}/r${round}/${role}/${slugScope(scope || role)}`. Khi Coordinator spawn 5 worker `qa-agent` mà không truyền `scope` (`C4`), cả 5 worker có cùng `source` là `.../r1/qa-agent/qa-agent`, dẫn đến `f5bca46c` ghi đè lên đúng KB entry `#642058` của `bc4c4dcf`!

#### Cách sửa chi tiết

**File `extension/src/pi-workflow/peer/worker-findings-kb-ingest.ts` (Dòng 12–43 và 82–96):**
1. Import thêm `hasNegativeConclusion` từ `./worker-report-shape.js`.
2. Trong `workerFindingSource(input)`: nếu `input.scope` rỗng hoặc trùng với `input.role`, trích xuất file path đầu tiên từ `input.title` hoặc gắn thêm `input.workerTabId?.slice(0, 8)` để mỗi worker có `source` duy nhất.
3. Trong `storeWorkerFindingsInKb`: sửa điều kiện thành `if (!hasStructuredFinding(text) && !hasNegativeConclusion(text))`.
```ts
import { hasNegativeConclusion, hasStructuredFinding, isPlaceholderWorkerReply } from './worker-report-shape.js';
```
```ts
export function workerFindingSource(input: WorkerFindingStoreInput): string {
  const rawScope = input.scope.trim() || input.title.trim() || input.role;
  const tabSuffix = input.workerTabId ? `-${input.workerTabId.slice(0, 8)}` : '';
  const scope = slugScope(rawScope) + (input.scope.trim() ? '' : tabSuffix);
  const role = slugScope(input.role) || 'worker';
  const round = input.round ?? 1;
  return `worker-findings/${input.parentTabId}/r${round}/${role}/${scope}`;
}
```
```ts
  if (!hasStructuredFinding(text) && !hasNegativeConclusion(text)) {
    return GAP_NO_STRUCTURED_FINDING;
  }
```

---

### Giải pháp A5 (Fix `S3` & `L1`): Mở rộng `EnoentFeedback` cho `read_code_block` & Sửa Loop Guard nhận diện JSON Error

#### Root Cause đã xác minh
1. **ENOENT Guard bỏ sót `read_code_block` (`S3`)**:
   - `extension/src/pi-workflow/session-host/tool-feedback-extension.ts:41` chỉ gọi `this.enoent.guardRead(e)` khi `e.toolName === 'read'`.
   - `tool-feedback-extension.ts:47` chỉ gọi `this.enoent.afterRead(e)` khi `e.toolName === 'read'`.
   - `extension/src/pi-workflow/session-host/tool-feedback-enoent.ts:51, 70` chỉ parse `ReadInputSchema` (`{ path }`) và đòi `e.isError === true`, trong khi `read_code_block` truyền `{ file_path }` (`ReadCodeBlockInputSchema`) và khi lỗi `FILE_NOT_FOUND` lại trả về chuỗi JSON `{"status":"error","code":"FILE_NOT_FOUND","message":"ENOENT: ..."}` với `e.isError === false`!
2. **Repetitive Tool Call Guard coi lỗi JSON của `read_code_block` là `success` (`L1`)**:
   - `extension/src/pi-workflow/session-host/repetitive-tool-call-guard.ts:207` tính `const failed = isError || isDeniedToolResult(e.result);` mà **không** gọi `isToolFailureResult(e.result)` (vốn đã có sẵn ở `repetitive-tool-call-detector.ts:79-91` để bắt `{"status":"error"`).
   - Đồng thời `extension/src/pi-workflow/session-host/repetitive-tool-call-detector.ts:96-98` lại đưa `'read_code_block'` vào `FAILURE_LOOP_EXEMPT_TOOLS`.

#### Cách sửa chi tiết

**1. File `extension/src/pi-workflow/session-host/tool-feedback-extension.ts` (Dòng 38–52):**
```ts
  onToolCall(e: FeedbackCallEvent): FeedbackBlock | undefined {
    this.sanitizePathInput(e);
    if (e.toolName === 'bash') return guardBashCall(e);
    return (e.toolName === 'read' || e.toolName === 'read_code_block') ? this.enoent.guardRead(e) : undefined;
  }

  onToolResult(e: FeedbackResultEvent): FeedbackResultPatch | undefined {
    if (e.toolName === 'ls') { this.enoent.afterLs(e); return undefined; }
    if (e.toolName === 'read' || e.toolName === 'read_code_block') {
      const hint = this.enoent.afterRead(e);
      if (hint) return hint;
    }
    return this.empty.afterResult(e);
  }
```

**2. File `extension/src/pi-workflow/session-host/tool-feedback-enoent.ts` (Dòng 13–18 và 48–74):**
- Import thêm `ReadCodeBlockInputSchema` từ `./models/tool-feedback.js`.
- Mở rộng `ENOENT_TEXT` thành `/ENOENT|no such file|"code"\s*:\s*"FILE_NOT_FOUND"/i`.
- Trong `afterRead`: coi một kết quả là miss nếu `e.isError || ENOENT_TEXT.test(text)` (vì `read_code_block` trả về JSON `"FILE_NOT_FOUND"` với `isError: false`). Nếu text đã có sẵn `[REAL LISTING` (do `read_code_block` tự đính kèm), vẫn gọi `this.tracker.recordMiss(directoryKey(abs))` để lần đoán mò thứ 3 bị `guardRead` chặn cứng!
- Trong `absOf`: hỗ trợ cả `ReadInputSchema` (`path`) và `ReadCodeBlockInputSchema` (`file_path`).
```ts
  afterRead(e: FeedbackResultEvent): FeedbackResultPatch | undefined {
    const abs = this.absOf(e.input);
    if (!abs) return undefined;
    const text = eventText(e);
    const isEnoent = ENOENT_TEXT.test(text);
    if (!e.isError && !isEnoent) { this.tracker.recordHit(directoryKey(abs)); return undefined; }
    if (!isEnoent) return undefined;
    this.tracker.recordMiss(directoryKey(abs));
    if (text.includes('[REAL LISTING')) return undefined;
    return { content: [...this.original(e), { type: 'text', text: this.hintFor(abs) }], isError: true };
  }
```
```ts
  private absOf(input: Record<string, unknown>): string | undefined {
    const parsedRead = ReadInputSchema.safeParse(input);
    if (parsedRead.success) return path.resolve(this.workspaceRoot, parsedRead.data.path);
    const parsedBlock = ReadCodeBlockInputSchema.safeParse(input);
    if (parsedBlock.success) return path.resolve(this.workspaceRoot, parsedBlock.data.file_path);
    debugLog('[tool-feedback] unparsable read input; passthrough');
    return undefined;
  }
```

**3. File `extension/src/pi-workflow/session-host/repetitive-tool-call-guard.ts` (Dòng 19–28 và 207):**
Import `isToolFailureResult` và dùng nó ở dòng 207:
```ts
    const failed = isError || isDeniedToolResult(e.result) || isToolFailureResult(e.result);
```

**4. File `extension/src/pi-workflow/session-host/repetitive-tool-call-detector.ts` (Dòng 96–98):**
Bỏ `'read_code_block'` khỏi `FAILURE_LOOP_EXEMPT_TOOLS`:
```ts
const FAILURE_LOOP_EXEMPT_TOOLS: ReadonlySet<string> = new Set([
  'read', 'ls',
]);
```

---

### Giải pháp A6 (Fix `C3` & `L3`): Bổ sung `taskId` vào `peer_agents`, Cho phép `peer_wait`/`peer_status` nhận `tabId`, và Cập nhật `filesCovered` Live

#### Root Cause đã xác minh
1. `toAgentStateRow` trong `extension/src/pi-workflow/peer/agent-state-tool.ts:38-56` không xuất trường `taskId: run?.taskId`. Khi kết quả `peer_spawn_parallel` bị nén sang TempKB, Coordinator gọi `peer_agents` chỉ thấy `tabId` nên truyền `tabId` vào `peer_wait(taskIds)` → nổ lỗi `PEER_008: Unknown peer task`.
2. `recordWorkerFiles` chỉ được gọi khi worker kết thúc turn, nên trong suốt lúc worker đang chạy (hoặc khi bị kill/chunked), `filesCovered` luôn bằng `0`.

#### Cách sửa chi tiết

**1. File `extension/src/pi-workflow/peer/agent-state-tool.ts` (Dòng 18–56):**
Thêm `taskId?: string;` vào `AgentStateRow` và trả về `taskId: run?.taskId` trong `toAgentStateRow`:
```ts
export interface AgentStateRow {
  tabId: string;
  taskId?: string;
  title: string;
  // ...
```
```ts
  return {
    tabId: entry.tabId,
    taskId: run?.taskId,
    title: entry.title,
    // ...
```

**2. File `extension/src/pi-workflow/peer/peer-tools-wait.ts` & `peer-tools-status.ts`:**
Trước khi gọi `deps.gateway.waitTask(id)` (hoặc `deps.bus.getStatus(id)`), nếu `id` khớp với một `tabId` đang có trong `getAgentRuns()` mà có `run.taskId`, tự động dịch `id` sang `run.taskId`:
```ts
function resolveTaskId(id: string): string {
  const byTab = getAgentRuns().getByTab(id);
  return byTab?.taskId ?? id;
}
```
Và gọi `const taskId = resolveTaskId(rawId);` trong vòng lặp của `peer_wait` và `peer_status`.

**3. File `extension/src/pi-workflow/peer/dispatch-tool-events.ts` (Dòng 16–31):**
Cập nhật `recordWorkerFiles` ngay khi mỗi tool call kết thúc (`event.phase === 'end'`):
```ts
import { recordWorkerFiles } from './worker-files-covered.js';
```
Trong `createToolEventHandler`:
```ts
    if (event.phase === 'start') {
      activity.toolStart();
    } else {
      activity.toolEnd();
      recordWorkerFiles(peer.tabId, [{ name: event.toolName, input: (event.args ?? {}) as Record<string, unknown> }]);
    }
```

---

### Giải pháp A7 (Fix `S2` & `L6`): Loại trừ `.pi/**` và `.code-intel*/**` khỏi `grep` và `find`

#### Root Cause đã xác minh
- Tại `extension/src/pi-workflow/pi-coding-tools.ts:128-137`, `createGrepTool(workspaceRoot)` và `createFindTool(workspaceRoot)` của `@mariozechner/pi-coding-agent` không loại trừ thư mục `.pi` (nơi chứa `.pi/sessions-backup-*` và `.pi/worker-findings-index.json`), khiến worker grep trúng các transcript cũ và hiểu nhầm là code dự án.

#### Cách sửa chi tiết

**File `extension/src/pi-workflow/pi-coding-tools.ts` (Dòng 95–137):**
Thêm wrapper lọc kết quả (hoặc truyền ignore pattern nếu input chưa chỉ định cụ thể vào `.pi`) để loại bỏ các dòng kết quả bắt đầu bằng `.pi/` hoặc `.pi\` hoặc `.code-intel`:
```ts
const INTERNAL_DIR_LINE = /^(?:\.pi[\\/]|(?:\.[\\/])?\.pi[\\/]|\.code-intel)/i;

function withoutInternalDirs<T extends { execute: (...args: any[]) => Promise<any> }>(tool: T): T {
  const orig = tool.execute.bind(tool);
  tool.execute = async (toolCallId: string, params: Record<string, unknown>, ...rest: unknown[]) => {
    const res = await orig(toolCallId, params, ...rest);
    const first = res?.content?.[0];
    if (first?.type === 'text' && typeof first.text === 'string') {
      const filtered = first.text
        .split('\n')
        .filter((line: string) => !INTERNAL_DIR_LINE.test(line.trim()))
        .join('\n');
      first.text = filtered || 'No matches found in workspace source.';
    }
    return res;
  };
  return tool;
}
```
Và bọc `createGrepTool` / `createFindTool`:
```ts
      withoutInternalDirs(withNotFoundHint(createGrepTool(workspaceRoot), 'grep', workspaceRoot)),
      withoutInternalDirs(withNotFoundHint(withDefaultFindLimit(createFindTool(workspaceRoot)), 'find', workspaceRoot)),
```

---

### Giải pháp A8 (Fix `S4` & `L4`): Fallback nén Persona theo cấu trúc Markdown Section (không cắt cụt 82% cuối file) & Kế thừa `nCtxDetected` khi tạo Worker Tab

#### Root Cause đã xác minh
1. **Persona Compressor cắt cụt 82% cuối file (`S4`)**:
   - Tại `extension/src/pi-workflow/session-host/persona-compressor.ts:33-37, 81-97`: Khi 3 worker spawn song song trên local LLM, request nén persona bị timeout 30s (`AbortSignal.timeout(30_000)`), rơi vào `catch` và gọi `truncate(trimmed, targetTokens)`.
   - Hàm `truncate` cắt cứng `persona.slice(0, targetTokens * 4)` (`4.800 chars` đầu tiên trên tổng `27.240 chars` của `security-agent.md`), làm mất hoàn toàn các section cuối (Step 2..9 và quy tắc báo cáo), và không cache kết quả fallback nên worker sau lại tốn 30s timeout tiếp.
2. **Worker mới không kế thừa `nCtxDetected = 16384` (`L4`)**:
   - Tại `extension/src/pi-workflow/peer/session-gateway.ts:91-99`, khi tạo host cho worker tab mới, `tabMeta.maxTokens` mặc định là `128000` (do `nCtxDetected` chỉ được gán sau khi tab đó bị lỗi 400 hoặc sau response đầu tiên), làm worker `c84a5eb6` chọn sai tier budget ở Turn 1 và nổ `CONTEXT_OVERFLOW: 23729 > 16384`.

#### Cách sửa chi tiết

**1. File `extension/src/pi-workflow/session-host/persona-compressor.ts` (Dòng 33–38 và 90–98):**
Thay `truncate(persona, targetTokens)` bằng hàm rút gọn theo từng markdown section (`## `) để mọi section đều giữ được tiêu đề và các gạch đầu dòng quan trọng nhất, đồng thời cache luôn kết quả fallback để các worker song song không phải chờ timeout 30s lặp lại:
```ts
function compressSectionsDeterministically(persona: string, targetTokens: number): string {
  const maxChars = Math.max(400, targetTokens * CHARS_PER_TOKEN);
  if (persona.length <= maxChars) return persona;
  const sections = persona.split(/(?=\n##\s+)/);
  if (sections.length <= 1) return persona.slice(0, maxChars).trimEnd() + '\n…[truncated]';
  const budgetPerSection = Math.max(160, Math.floor(maxChars / sections.length));
  return sections
    .map((sec) => (sec.length <= budgetPerSection ? sec.trim() : sec.slice(0, budgetPerSection).trimEnd() + '\n…'))
    .join('\n\n')
    .slice(0, maxChars);
}
```
Và trong `runCompression`:
```ts
  } catch (err) {
    debugLog(`[persona-compressor] LLM compression failed (${String(err)}); using section-preserving fallback`);
    const fallback = compressSectionsDeterministically(trimmed, targetTokens);
    writeCached(key, fallback, targetTokens);
    return fallback;
  }
```

**2. File `extension/src/pi-workflow/peer/session-gateway.ts` (Dòng 90–102):**
Trong `resolveContextWindow(tabId)`, nếu tab hiện tại chưa có `nCtxDetected`, tìm trong `deps.getTabs()` xem có tab nào cùng `model` đã phát hiện `nCtxDetected` chưa (ví dụ Coordinator tab đã biết `nCtxDetected = 16384`) để kế thừa ngay lập tức:
```ts
  function resolveContextWindow(tabId: string): number | undefined {
    const tabs = deps.getTabs();
    const tabMeta = tabs.find((t) => t.id === tabId);
    if (tabMeta?.nCtxDetected && tabMeta.nCtxDetected > 0) return tabMeta.nCtxDetected;
    const sameModelDetected = tabs.find(
      (t) => t.model === tabMeta?.model && t.nCtxDetected && t.nCtxDetected > 0,
    )?.nCtxDetected;
    if (sameModelDetected) return sameModelDetected;
    if (tabMeta?.maxTokens && tabMeta.maxTokens > 0) return tabMeta.maxTokens;
    return deps.defaultContextWindow?.();
  }
```

---

### Giải pháp A9 (Fix Issue `A7`): Chống hiệu ứng Model nhại `[THINKING DIGEST → TempKB#tkb-*]`

#### Root Cause đã xác minh
- Tại `extension/src/pi-workflow/transcript-compaction/thinking-compactor.ts:130-135`, việc chèn chuỗi `[THINKING DIGEST → TempKB#tkb-N]` vào chính `msg.content` của `assistant` trong lịch sử hội thoại khiến các model 16K (như Qwen3-Coder) bắt chước pattern này ở lượt sinh tiếp theo và tự in ra 48 dòng `[THINKING DIGEST → TempKB#tkb-350..820]` giả (tab `73309d23` msg `#129`).

#### Cách sửa chi tiết

**File `extension/src/pi-workflow/transcript-compaction/thinking-compactor.ts` (Dòng 126–137):**
1. Khi thay thế block `thinking`, nếu message assistant đó đã có block `text` hoặc `toolCall`, chỉ cần xóa block `thinking` đã nén (hoặc rút gọn thành chuỗi rỗng) thay vì nối thêm dòng text `[THINKING DIGEST → TempKB#tkb-N]` vào block `text` của assistant (vốn làm model tưởng đó là định dạng trả lời mẫu của assistant).
2. Chỉ giữ digest text ngắn gọn khi message assistant không có bất kỳ block `text` hay `toolCall` nào khác.

---

## PHẦN B — 6 Giải Pháp Sửa Bug Codebase Dự Án (Do các Worker phát hiện trong UAT)

Bên cạnh các lỗi của engine điều phối SDLC Chat ở Phần A, các worker trong 2 phiên UAT đã tìm ra **6 bug thật trong mã nguồn dự án** (đã kiểm chứng 100% trên code hiện tại):

### B1. `backend/src/rag/semantic-cache.ts` (Dòng 12–21) — `invalidate(docId)` rỗng & `sanitize()` làm hỏng tiếng Việt
- **Root Cause**:
  1. `sanitize(q)` dùng `.replace(/[^\x00-\xFF]/g, '')` xóa sạch toàn bộ ký tự Unicode > `U+00FF` (làm các câu truy vấn tiếng Việt bị biến dạng hoặc trùng hash). `crypto.createHash('sha256').update(q.trim().toLowerCase(), 'utf8')` hỗ trợ UTF-8 trực tiếp, không cần cắt Latin-1.
  2. `invalidate(docId)` so sánh `if (k.startsWith(docId))` trên key SHA-256 hex và thân vòng lặp rỗng `{ /* simplified */ }`.
- **Cách sửa**:
  Lưu `docIds?: string[]` hoặc `query: string` trong entry của `Map`, bỏ `.replace(/[^\x00-\xFF]/g, '')` khi băm SHA-256 UTF-8, và trong `invalidate(docId)` gọi `this.cache.delete(k)` khi key hoặc metadata khớp `docId`.

### B2. `backend/src/routes/rag.ts` (Dòng 18–23) — `jwtStub` chỉ kiểm tra prefix `'Bearer '` mà không verify JWT
- **Root Cause**: `jwtStub` chỉ kiểm tra `if (!auth || !auth.startsWith('Bearer '))` rồi `await next()`, cho phép token giả `Bearer anything` đi qua toàn bộ `/api/v1/rag/*`.
- **Cách sửa**: Gọi hàm `verifyJwt(token)` từ `backend/src/admin/db/jwt.ts` (hoặc middleware xác thực chuẩn của backend) để xác thực chữ ký và hạn `exp` của token, trả về `401` nếu token không hợp lệ.

### B3. `extension/src/services/concurrency-tuner.ts` (Dòng 57–64) — `measureLatency` chia sai cho `sampleCount` khi chạy `Promise.all`
- **Root Cause**: `measureLatency` chạy `this.config.sampleCount` (3) probes **song song** qua `await Promise.all(probes)`, nhưng lại lấy tổng thời gian wall-clock `(Date.now() - start) / this.config.sampleCount`, làm latency đo được bị nhỏ hơn thực tế 3 lần (luôn chọn `maxConcurrency = 8`).
- **Cách sửa**: Đo thời gian từng probe riêng lẻ rồi lấy trung bình cộng:
  ```ts
  private async measureLatency(probeFn: () => Promise<void>): Promise<number> {
    const durations = await Promise.all(
      Array.from({ length: this.config.sampleCount }, async () => {
        const start = Date.now();
        await probeFn();
        return Date.now() - start;
      }),
    );
    return durations.reduce((a, b) => a + b, 0) / durations.length;
  }
  ```

### B4. `backend/src/admin/db/password.ts` (Dòng 3–14) — PBKDF2 chỉ dùng 10.000 iterations & `timingSafeEqual` thiếu kiểm tra độ dài buffer
- **Root Cause**:
  1. `ITERATIONS = 10000` thấp hơn nhiều so với khuyến nghị OWASP cho PBKDF2-SHA512 (≥ 210.000).
  2. `crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(verify, 'hex'))` sẽ ném `RangeError` nếu `hash` trong DB bị hỏng/khác độ dài byte với `verify`.
- **Cách sửa**: Kiểm tra `hashBuf.length === verifyBuf.length` trước khi gọi `crypto.timingSafeEqual(hashBuf, verifyBuf)`. (Lưu ý: nếu tăng `ITERATIONS`, cần encode số iterations vào chuỗi hash hoặc giữ tương thích ngược cho hash cũ 2-part `salt:hash`).

### B5. `backend/src/servers/atlassian/clients/jira-client.ts` (Dòng 18–178) — Thiếu `encodeURIComponent` trên Path/Query Parameters
- **Root Cause**: Các phương thức `getIssue`, `updateIssue`, `deleteIssue`, `getTransitions`, `transitionIssue`, `addComment`, `updateComment`, `deleteComment`, `getIssueWatchers`, `addWatcher`, `removeWatcher`, `getFieldOptions`, `getProjectStatuses`, `getProjectComponents` nối trực tiếp `${key}`, `${commentId}`, `${username}`, `${fieldId}`, `${projectKey}` vào URL mà không qua `encodeURIComponent(...)`.
- **Cách sửa**: Bọc các tham số path/query bằng `encodeURIComponent(...)` (ví dụ `encodeURIComponent(key)`, `encodeURIComponent(commentId)`, `encodeURIComponent(username)`).

### B6. `extension/src/slash/report.generator.ts` (Dòng 56–69) & `extension/src/slash/full.detection.ts` (Dòng 66–75) — `errorReport` và `failOpen` trả về `score: 0` nhưng `pass: true`
- **Root Cause**: Khi scanner gặp lỗi, `errorReport` và `failOpen` trả về `{ score: 0, pass: true, ... }`, làm sai lệch ngữ nghĩa điểm số (`score: 0 < PASS_THRESHOLD (75)` nhưng `pass: true`).
- **Cách sửa**: Đồng bộ ngữ nghĩa `pass` với `score` hoặc đánh dấu trạng thái `skipped/failOpen` rõ ràng theo thiết kế của `/check` command.

---

## PHẦN C — Thứ Tự Thực Thi & Lệnh Kiểm Chứng (Checklist cho AI Fixer)

1. **Bước 1 (P0 — Sửa lõi Multi-Agent Engine)**:
   - Thực hiện **Giải pháp A1** (`envelope.ts`, `turn-executor.ts`)
   - Thực hiện **Giải pháp A2** (`dispatch-turn-execute.ts`, `expired-worker-collector.ts`, `worker-watchdog-race.ts`, `worker-work-loop-run.ts`)
   - Thực hiện **Giải pháp A3** (`temp-kb-compaction-store.ts`, `worker-findings-recall-target.ts`)
   - Thực hiện **Giải pháp A4** (`worker-findings-kb-ingest.ts`)
2. **Bước 2 (P1 — Sửa Tool Guards, Peer Tracking & Persona/Context)**:
   - Thực hiện **Giải pháp A5** (`tool-feedback-extension.ts`, `tool-feedback-enoent.ts`, `repetitive-tool-call-guard.ts`, `repetitive-tool-call-detector.ts`)
   - Thực hiện **Giải pháp A6** (`agent-state-tool.ts`, `peer-tools-wait.ts`, `peer-tools-status.ts`, `dispatch-tool-events.ts`)
   - Thực hiện **Giải pháp A7** (`pi-coding-tools.ts`)
   - Thực hiện **Giải pháp A8** (`persona-compressor.ts`, `session-gateway.ts`)
   - Thực hiện **Giải pháp A9** (`thinking-compactor.ts`)
3. **Bước 3 (P2 — Sửa 6 Bug Codebase `B1..B6`)**:
   - Thực hiện **B1 → B6** trên `backend/src/` và `extension/src/`.
4. **Bước 4 (Chạy Verification)**:
   ```powershell
   cd extension
   npx tsc -p ./ --noEmit
   npx vitest run src/pi-workflow
   cd ../backend
   npx tsc -p ./ --noEmit
   ```


---

## PHẦN D — Đợt Chốt Sau UAT Tối 2026-11-28 (Giải pháp `U1..U6`)

Toàn bộ 6 giải pháp sửa các lỗi phát hiện từ phiên chạy UAT tối 28/11 (`L1..L9` và giải đáp các Mục mở §9 của `UAT-RUN-REPORT-2026-11-28.md`) đã được tách riêng đầy đủ kèm code mẫu drop-in tại:
👉 `documents/SA4E-445/UAT-FOLLOWUP-FIX-BLUEPRINT-2026-11-29.md`
