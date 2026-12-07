# EBV — Evidence-Backed Verification (Design for review)

> Trạng thái: **DRAFT — chờ review**. Chưa implement.
> Bối cảnh: SA4E-445, sự cố tab `security-agent → backend/src (` (verify) bị
> `REPETITIVE_EMPTY_SEARCH` giết trong khi report đầu vào là hallucinated.
> Nguyên tắc: **System sở hữu Evidence + Control Flow; Model chỉ đọc → chốt.**
> Không đổ lỗi cho model context nhỏ; mọi cơ chế dưới đây là deterministic.

---

## 1. Vấn đề & mục tiêu

### 1.1 Chuỗi thất bại (root cause hệ thống)
1. Compaction evict raw reads → model **bịa trích dẫn** (`file:200-265` của file 36 dòng).
2. Tool trả **rỗng (đúng)** → model **không tin**, lặp lại truy vấn y hệt.
3. Guard `REPETITIVE_EMPTY_SEARCH` **abort** thay vì **chuyển hướng**.

### 1.2 Mục tiêu thiết kế
- **G1** — Không cho trích dẫn bịa tồn tại: mọi `file:line`/symbol phải được **ledger** chống lưng.
- **G2** — Empty result là **kết luận** (UNVERIFIABLE), không phải "tìm lại".
- **G3** — Loop bị **chuyển hướng** (nudge + advance), không abort.
- **G4** — Model context nhỏ chỉ làm 1 việc nhỏ/lượt; hệ thống giữ trạng thái.
- **G5** — Tận dụng tối đa hạ tầng sẵn có (`finding-verify.ts`, `worker-findings-index.ts`, `findings-directive.ts`, guard).

### 1.3 Non-goals
- Không làm model "thông minh hơn".
- Không thay thế guard cho session thường (chỉ áp dụng cho session verify — `ebvMode`).
- Không đọc/ghi thêm I/O ngoài `.pi/sessions/{sessionId}/`.

---

## 2. Kiến trúc tổng quan

```
                 ┌─────────────────────────────────────────────┐
   report/task → │  Decomposer (system) → F1..Fn + citations    │
                 └───────────────┬─────────────────────────────┘
                                 │ CursorState
   worker turn →  ┌──────────────▼──────────────┐   tool events
   prompt wrap →  │  EBV Harness (per turn)      │──► EvidenceLedger
                  │  - inject LEDGER table       │◄── recordToolResult
                  │  - inject CURSOR directive   │
                  │  - bind citations            │
                  └──────────────┬──────────────┘
                                 │ on empty / duplicate
                  ┌──────────────▼──────────────┐
                  │  VerificationGuard (thay    │──► nudge / advance (KHÔNG abort)
                  │  checkEmptySearches)        │
                  └─────────────────────────────┘
```

Thành phần chính:
| Thành phần | File mới | Nhiệm vụ |
|---|---|---|
| Evidence Ledger | `peer/evidence-ledger.ts` | Ghi + đọc ledger (system-owned) |
| Citation binding | `peer/citation-binding.ts` | Bind claim ↔ ledger, phát hiện orphan |
| Cursor | `peer/verification-cursor.ts` | State machine F1..Fn + directive |
| Guard verify | `session-host/verification-guard.ts` | Empty→advance, duplicate→nudge |
| Decomposer | `peer/finding-decomposer.ts` | Report → F1..Fn (bounded) |

Tích hợp:
- `dispatch.ts::onToolEvent` → gọi `recordToolResult` (end phase).
- `dispatch.ts::runTurn` → wrap prompt bằng `renderLedger + nextDirective` khi `ebvMode === 'verify'`.
- `repetitive-tool-call-guard.ts` → nhánh verify dùng `VerificationGuard`.
- (Ghi chú: "EBV Harness" trong sơ đồ = tổ hợp dispatch-wrap + cursor + ledger, KHÔNG phải file riêng.)

---

## 3. Data model — Evidence Ledger

### 3.1 File
`{workspaceRoot}/.pi/sessions/{sessionId}/evidence-ledger.json`
(cùng chỗ với `worker-findings-index.json`; per-session, tự dọn).

### 3.2 Schema (zod, versioned)
```ts
const LedgerFileSchema = z.object({
  version: z.literal(1),
  sessionId: z.string(),
  workspaceRoot: z.string(),
  updatedAt: z.string(),
  entries: z.array(LedgerEntrySchema),
  cursor: CursorStateSchema,
});

const LedgerEntrySchema = z.object({
  id: z.string(),                 // = sha1(tool + normalizedArgs) — idempotent
  tool: z.enum(['read','read_code_block','grep','find','code_search','ls']),
  kind: z.enum(['file-read','symbol-search','file-list']),
  args: z.record(z.string(), z.unknown()),    // normalized: {path?, pattern?, start_line?, end_line?}
  file: z.string().optional(),    // file-read
  lineStart: z.number().optional(),
  lineEnd: z.number().optional(),
  symbols: z.array(z.string()).default([]), // symbol-search: symbols FOUND (0 = empty)
  found: z.boolean(),             // false cho grep/find rỗng
  contentHash: z.string().optional(),       // file-read: hash slice trả về
  at: z.string(),
  findingId: z.string().optional(),         // bound bởi cursor
});

const FindingStateSchema = z.object({
  id: z.string(),                 // 'F1'..'Fn'
  claim: z.string(),              // text finding cần verify (từ report)
  citations: z.array(z.string()), // ['backend/src/x.ts:192-196', 'getJwtSecret', ...]
  status: z.enum(['pending','reading','bound','unverifiable','done']),
  boundEntryIds: z.array(z.string()).default([]),
  missingRefs: z.array(z.string()).default([]),
  verdict: z.enum(['confirmed','refuted','unverifiable']).optional(),
  updatedAt: z.string(),
});

const CursorStateSchema = z.object({
  findings: z.array(FindingStateSchema),
  activeId: z.string().nullable(),
});
```

### 3.3 Bất biến (invariants)
- **I1** `entries` append-only trong 1 session (idempotent theo `id`).
- **I2** `found=false` (empty search) **không** bao giờ sinh `symbols`.
- **I3** `contentHash` chỉ có ở `file-read`; là cơ sở để phát hiện file đổi giữa 2 lần đọc.
- **I4** `cursor.activeId` ∈ findings, hoặc null khi tất cả `done`.
- **I5** Ledger là **single source of truth** — model không được ghi vào (chỉ system).

### 3.4 Vòng đời
- **Tạo**: khi verifier worker start (Decomposer chạy) → file rỗng + cursor.
- **Ghi**: mỗi `onToolEvent` end phase → `recordToolResult`.
- **Đọc**: mỗi turn → `renderLedger` (bảng gọn) + `nextDirective`.
- **Dọn**: khi session kết thúc (đã có cơ chế dọn `.pi/sessions`).

---

## 4. API — Citation binding

### 4.1 `evidence-ledger.ts`
```ts
/** Ghi 1 tool result vào ledger (idempotent). Trả entry hoặc null nếu bỏ qua. */
export function recordToolResult(
  file: LedgerFile, event: ToolLiveEvent, workspaceRoot: string,
): LedgerEntry | null;

/** Nạp ledger từ disk (versioned); corrupt → ledger rỗng + log. */
export function loadLedger(sessionId: string, workspaceRoot: string): LedgerFile;

/** Ghi ledger (atomic: tmp + rename). */
export function saveLedger(file: LedgerFile): void;

/** Bảng gọn để inject vào prompt (giới hạn N dòng, ưu tiên entry mới + entry của finding active). */
export function renderLedger(file: LedgerFile, maxRows?: number): string;
```

`recordToolResult` logic:
- `phase !== 'end'` → null.
- `read`/`read_code_block`: parse `file_path`+`start_line`/`end_line` (hoặc toàn file), `contentHash = sha1(result.slice)`, `kind='file-read'`.
- `grep`/`find`/`code_search`: `found = !isEmptyResult`, `symbols = found ? extractSymbols(result) : []`, `kind='symbol-search'`.
- `ls`: `kind='file-list'`.
- `id = sha1(tool + stableStringify(args))`; nếu đã có → bỏ qua (idempotent).
- `extractSymbols(result)`: helper tách symbol khỏi grep/code_search output (dòng `file:line: match` → tên symbol; có thể tái dùng `extractCitations`).

### 4.2 `citation-binding.ts`
```ts
/** Map 1 citation → ledger entry phủ nó (file-read phủ file+range; symbol-search found symbol). */
export function backingEntry(citation: string, ledger: LedgerFile): LedgerEntry | undefined;

/** Bind 1 finding: mọi citation phải có backing → bound; thiếu → unverifiable + missingRefs. */
export function bindFinding(f: FindingState, ledger: LedgerFile): FindingState;

/** Khi model tự đẻ citation MỚI (không có trong report): phải có read trong ledger, nếu không → orphan. */
export function checkOrphanCitation(claimText: string, ledger: LedgerFile): { ok: boolean; missing: string[] };
```

`backingEntry(citation)`:
- Nếu `FILE_LIKE` (có đuôi source): tìm `file-read` có `file` khớp (suffix-match như `finding-round-conflict.refsMatch`) và `lineStart<=citedLine<=lineEnd` (nếu trích có dòng).
- Nếu symbol: tìm `symbol-search` có `found && symbols.includes(symbol)`, HOẶC `file-read` có `file` trỏ đúng file (đọc lại file từ `file`, dùng `finding-verify.readContains`; `contentHash` chỉ để so version).
- Trả `undefined` nếu không có → citation là **orphan**.

`bindFinding`:
```
for each citation:
  e = backingEntry(citation, ledger)
  if e: boundEntryIds.push(e.id)
  else: missingRefs.push(citation)
status = missingRefs.length === 0 ? 'bound' : 'unverifiable'
```

### 4.3 Tái dùng `finding-verify.ts`
- `extractCitations(text)` → tách citations từ claim.
- `refsMatch` (từ `finding-round-conflict.ts`) → so khớp file suffix.
- `readContains` → kiểm tra symbol trong file (đã có).
- `formatCheck` → marker `[SYSTEM-CHECK …]` (giữ nguyên cho coordinator).

---

## 5. State machine — Cursor

### 5.1 Trạng thái
```
pending ──assign──► reading ──tool result đủ citations──► bound ──► done
   │                   │
   │                   ├──empty search (finding này)──► unverifiable ──► done
   │                   └──duplicate query (nudge)──► (ở lại reading, tăng nudgeCount)
   └──(bỏ qua finding không có citation)──► unverifiable
```

### 5.2 Chuyển tiếp (do system điều khiển)
| Sự kiện | Hành vi system | Directive tới model |
|---|---|---|
| Decompose xong | `activeId=F1` | `F1: đọc <file> rồi chốt verdict. Nghiêm cấm trích dòng chưa đọc.` |
| `recordToolResult` khớp citation F_active | set `boundEntryIds` | (im lặng) |
| Empty search cho F_active | `status=unverifiable`, `activeId=F_next` | `F1 = UNVERIFIABLE (không tìm thấy <ref>). Chuyển sang F2.` |
| Duplicate query (trùng ledger empty) | `nudgeCount++`; nudge 1 lần (`MAX_NUDGE=1`) → advance | `Đã có 0 kết quả cho <query>. KHÔNG lặp. Chốt UNVERIFIABLE.` |
| `bindFinding` = bound | `status=bound` | `F1 bound. Chốt [CONFIRMED]/[REFUTED] kèm #id.` |
| Tất cả `done` | `activeId=null` | `Viết báo cáo cuối: chỉ dùng entry đã bound; F nào unverifiable ghi rõ.` |

### 5.3 API
```ts
export function nextDirective(file: LedgerFile): string;     // render directive theo activeId
export function onToolResult(file: LedgerFile, entry: LedgerEntry): void; // cập nhật cursor
export function onEmptySearch(file: LedgerFile, tool: string, args: unknown): void; // advance
export function onDuplicateQuery(file: LedgerFile, entryId: string): 'nudge' | 'advance';
export function allDone(file: LedgerFile): boolean;
```

### 5.4 Decomposer (`finding-decomposer.ts`)
- Input: report text đầy đủ (≤16000; nếu >16000 → dùng Index+Recall, xem §8.1).
- Tách theo heading/bullet thành F1..Fn (bounded `MAX_FINDINGS=12`).
- Mỗi F: `claim` = text ngắn, `citations = extractCitations(claim)`.
- F không có citation → `unverifiable` ngay (không đọc).
- **Không dùng LLM** (deterministic, tránh hallucination lồng).
- Report > 16000: lưu file/KB, chỉ đẩy index `F1..Fn` + citation vào task; worker `recall(Fi)` khi cần.
- **Nơi gọi**: `dispatch.runTurn` gọi Decomposer 1 lần khi worker start (nếu `ebvMode=verify`); kết quả → `CursorState` trong ledger.

---

## 6. Tích hợp Guard (verify mode)

### 6.1 Kích hoạt (Option C — theo task-type, không theo role)
- EBV bật khi session/task có cờ **`ebvMode = verify`** (task-type verify), KHÔNG phân biệt role.
- Bao trọn: `isVerifier` workers **và** coordinator khi đọc (parallel mode / verify) **và** worker thường đang verify.
- Cờ `ebvMode` do nơi tạo task set (spawn verify / round-2 / coordinator parallel-verify).
- Session không-verify giữ nguyên `RepetitiveToolCallGuard` (không hồi quy).

### 6.2 `verification-guard.ts`
Thay `checkEmptySearches` bằng:
```
onEmptySearch(tool, args):
  entry = findLedgerEmpty(tool, args)
  if entry (duplicate):
     r = onDuplicateQuery(cursor, entry.id)
     if r === 'nudge': emitDirective(nudge); return  // KHÔNG trip
     else: onEmptySearch(cursor, tool, args); return  // advance, KHÔNG trip
  else:
     record empty entry; onEmptySearch(cursor, tool, args)  // advance
```
- **Không** push vào `emptySearches` của guard cũ.
- Hard-abort chỉ khi: `nudgeCount > MAX_NUDGE (1)` cho **cùng** finding (bỏ qua directive) — abort với message **"EBV: model bỏ qua directive, dừng để coordinator xử lý"** (không phải "doom loop").

### 6.3 Duplicate detection
- `entry.id` đã có trong ledger với `found=false` → duplicate.
- So khớp theo `tool + normalizedArgs` (chuẩn hóa path: bỏ `./`, lower, chuẩn dấu `/`).

---

## 7. Thay đổi Prompt (worker verifier)

`runTurn` khi `ebvMode === 'verify'`:
```
wrapped = basePrompt
        + renderLedger(ledger, maxRows=20)      // bảng bằng chứng
        + '\n\n' + nextDirective(ledger)         // cursor directive
```
- Ledger render ưu tiên: entry của `activeId` + 5 entry mới nhất.
- Directive nêu rõ: *"Chỉ trích file:line đã có trong LEDGER. Thiếu → ghi UNVERIFIABLE, KHÔNG tự bịa."*
- Lifecycle: `loadLedger` đầu turn → wrap → sau turn `saveLedger`.

---

## 8. Edge cases & giới hạn

| # | Edge case | Xử lý |
|---|---|---|
| 8.1 | Report > 16000 ký tự (`PEER_MESSAGE_MAX_CHARS`) | KHÔNG nâng cap, KHÔNG LLM tóm tắt. Report gốc → file/KB; worker nhận **index** `F1..Fn` + citation; dùng `recall(Fi)` lấy phần cần (tái dùng `worker-findings-index`/`recall`). Decomposer deterministic tách theo cấu trúc. (Cap 4000 trong `bus.ts` chỉ là transcript hiển thị, không phải task.) |
| 8.2 | Model trích dòng trong file đã đọc nhưng sai range | `backingEntry` suffix-match + range check → orphan nếu ngoài range. |
| 8.3 | File đổi giữa 2 lần đọc (hash khác) | `contentHash` so → entry mới, binding dùng entry mới nhất. |
| 8.4 | `code_search` 0 kết quả nhưng symbol có thật (chưa index) | `found=false` → unverifiable; cho phép 1 `grep` fallback trước khi chốt. |
| 8.5 | Model đọc file KHÔNG nằm trong citations của F_active | Vẫn record vào ledger (I1), nhưng không bind cho F_active → directive nhắc "đọc đúng file của F". |
| 8.6 | 2 finding trùng citation | Chấp nhận; binding dùng chung entry. |
| 8.7 | Ledger corrupt | `loadLedger` → rỗng + log; EBV degrade về guard cũ. |

---

## 9. Ánh xạ code (files thêm/sửa)

**Thêm mới:**
- `extension/src/pi-workflow/peer/evidence-ledger.ts` (~140 dòng)
- `extension/src/pi-workflow/peer/citation-binding.ts` (~90)
- `extension/src/pi-workflow/peer/verification-cursor.ts` (~110)
- `extension/src/pi-workflow/peer/finding-decomposer.ts` (~80)
- `extension/src/pi-workflow/session-host/verification-guard.ts` (~90)

**Sửa:**
- `dispatch.ts::onToolEvent` → `recordToolResult` (verify mode).
- `dispatch.ts::runTurn` → gọi Decomposer + load/save ledger + wrap ledger+directive (verify mode).
- `tab-tools.ts`/`delegation-rounds.ts`/`dispatch.ts` → set `ebvMode='verify'` khi spawn verify / round-2 / parallel-verify.
- `repetitive-tool-call-guard.ts` → chọn `VerificationGuard` khi `ebvMode`.
- `findings-directive.ts` → thêm 1 dòng "chỉ trích entry trong LEDGER".
- `finding-verify.ts` → **thêm line-aware check** (giữ `fileExists`/`symbolFound`, thêm range check `file:start-end`; vá "line suffix dropped").

**Tái dùng (không sửa):** `finding-round-conflict.ts`, `worker-findings-index.ts`, `worker-findings-recall.ts`.

---

## 10. Test plan

| Test | Nội dung |
|---|---|
| `finding-verify.test.ts` (mở rộng) | line-aware: `file:200-265` của file 36 dòng → UNVERIFIED; symbol đúng range → VERIFIED; suffix-match. |
| `evidence-ledger.test.ts` | record idempotent; empty → found=false, symbols=[]; file-read hash; render bounded. |
| `citation-binding.test.ts` | bound khi có read phủ; unverifiable khi orphan; suffix-match; range check; symbol trong file. |
| `verification-cursor.test.ts` | assign→reading→bound→done; empty→unverifiable+advance; duplicate→nudge→advance; allDone. |
| `finding-decomposer.test.ts` | tách F1..Fn; F không citation → unverifiable; bounded 12. |
| `verification-guard.test.ts` | empty KHÔNG trip (advance); duplicate → 1 nudge → advance; >1 (bỏ qua directive) → abort message EBV. |
| integration | verifier worker với report hallucinated (fixture tab 13) → KẾT THÚC bằng UNVERIFIABLE + báo cáo, KHÔNG circuit-breaker. |

---

## 11. Câu hỏi cần bạn quyết (review)

1. **Report > 16000 (`PEER_MESSAGE_MAX_CHARS`)** — ✅ ĐÃ CHỐT: **KHÔNG nâng cap, KHÔNG dùng LLM tóm tắt** (tóm tắt bằng LLM = patch, dễ bịa/mất finding). Dùng **Index + Recall** (tái dùng `worker-findings-index.ts` + `worker_findings_recall.ts`): report gốc lưu file/KB, worker nhận index `F1..Fn` + citation ngắn, cần phần nào gọi `recall(Fi)`. Decomposer deterministic tách theo heading/bullet. (Không đụng `constants.ts`/`bus.ts`.)
2. **Phạm vi áp dụng** — ✅ ĐÃ CHỐT (Option C): bật theo **`ebvMode = verify`** (task-type), KHÔNG theo role. Bao trọn isVerifier + coordinator khi đọc (parallel/verify) + worker thường đang verify; không đụng session không-verify.
3. **Ngưỡng nudge** — ✅ ĐÃ CHỐT: `MAX_NUDGE = 1` (duplicate đầu → 1 directive; vẫn lặp → advance, KHÔNG abort). Hợp model nhỏ (khó tự sửa; nudge nhiều = lãng phí).
4. **Decomposer deterministic** — ✅ ĐÃ CHỐT: deterministic (không LLM), tách theo heading/bảng/bullet + regex citation (`extractCitations`). Cùng input → cùng output; không hallucination lồng; test golden được. Fallback prose → paragraph → 1 finding unverifiable.
5. **Ledger vs `formatCheck` trong coordinator recall** — ✅ ĐÃ CHỐT (phương án tối ưu): **KHÔNG thay** `formatCheck` (cần ground truth session-independent; ledger là worker-session-scoped). **BỔ SUNG** line-aware check vào `finding-verify.ts`: với `file:start-end` đọc file, check `lineCount >= end` (+ tùy chọn symbol trong range) → vá lỗ hổng "line suffix dropped" (bắt "dòng 200-265 của file 36 dòng"). Ledger không đụng recall.
6. **Giữ `REPETITIVE_EMPTY_SEARCH` cho non-verify** — ✅ ĐÃ CHỐT: có (chỉ `ebvMode=verify` dùng EBV; non-verify giữ nguyên, không hồi quy).

---

## 12. Tóm tắt 1 câu
EBV biến verify từ *"model tự nhớ + tự sửa + bị giết"* thành *"system giữ bằng chứng + system chốt trạng thái + model chỉ đọc & báo"*, dùng lại `finding-verify` và per-session index sẵn có.