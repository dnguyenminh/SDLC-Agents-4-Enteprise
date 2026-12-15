# SA4E-476 — Extension mirror của workspace allowlist chưa đăng ký **workspace folder đang mở**

**Ticket:** SA4E-476 · **Branch:** `SA4E-445` · **Phạm vi:** extension (`extension/src/**`) + tài liệu epic.
**Đối chiếu:** SA4E-475 đã sửa **nửa backend** (repo root là required root trong `WorkspaceAllowlist`).
SA4E-476 sửa **nửa extension** — cùng một nguyên tắc, đối xứng.

| Bằng chứng | File |
|---|---|
| Live transcript (extension host vs backend) | `extension-mirror-live-transcript.md` |
| Root cause → fix → proof (file này) | `extension-mirror-fix.md` |
| Nửa backend của SA4E-475 (không sửa lại) | `README.md`, `ac9-live-proof.md` |

---

## 1. Root cause

Extension có **mirror** của allowlist backend: `extension/src/services/allowlist-mirror.ts`.
Trước fix, mirror **chỉ** đọc 2 nguồn *cấu hình*:

| Nguồn | Code (trước fix) | Vai trò |
|---|---|---|
| Setting `sdlcAgents.workspace.workspaceRoots` | `allowlist-mirror.ts:74-85` (`readSettingRoots`) | root bổ sung |
| Env `MCP_WORKSPACE_ROOTS` | `allowlist-mirror.ts:87-91` (`readEnvRoots`) | root bổ sung (fallback) |

⇒ **Thư mục workspace đang mở trong VS Code (`vscode.workspace.workspaceFolders[*].uri.fsPath`) không bao giờ
được đăng ký.** Trong khi backend (SA4E-475) đã coi repo root là *required root* (luôn được allow).

Hệ quả — **đúng đường code của lỗi live**:

```text
LLM → Extension(9183) → Backend(48721)
        │
        └─ Base64ProxyService.proxyInput()            extension/src/services/Base64ProxyService.ts:99-140
             └─ resolvePathOrThrow(filePath, base_dir) extension/src/services/Base64ProxyService.ts:181-189
                  └─ resolveWorkspacePath(...)          extension/src/services/PathResolver.ts:101-130
                       └─ resolveWithBaseDir(...)       extension/src/services/base-dir-resolution.ts:81-108
                            └─ admit() → isRootAllowlisted(normalizedRoot)   base-dir-resolution.ts:67-74
                                 └─ allowlist-mirror.isRootAllowlisted()  ← ROOT KHÔNG CÓ REPO ROOT ⇒ false
```

`isRootAllowlisted()` (`allowlist-mirror.ts:94-101`) tra **exact key** trong snapshot ⇒ `base_dir` = repo root
(open workspace folder) không có trong set ⇒ rơi xuống nhánh worktree-trust ⇒ thư mục phẳng (không phải git
worktree) bị từ chối với đúng message legacy:

```text
PATH_REJECTED_OUTSIDE_ALLOWLIST: Workspace root 'C:\projects\kiro\SDLC-Agents-4-Enterprise' is not registered in the allowlist. Configure MCP_WORKSPACE_ROOTS to include this path.
```

**Vì sao "nửa extension" là bug thật (không phải cấu hình):** `sdlcAgents.workspace.workspaceRoots` /
`MCP_WORKSPACE_ROOTS` là cấu hình *bổ sung* của nhà vận hành; **workspace folder đang mở** là dữ liệu *runtime
của chính window* mà extension đã biết (`vscode.workspace.workspaceFolders`). Nguyên tắc "repo root luôn được
allow" của backend (SA4E-475) phải đối xứng ở extension, nếu không extension từ chối đúng thứ mà user đang mở.

---

## 2. Fix

Chỉ **1 file production** đổi: `extension/src/services/allowlist-mirror.ts`.

### 2.1 Nguyên tắc (đối xứng `mergeRequiredRoots` của backend)

| Nguồn | Sau fix | Thứ tự ưu tiên |
|---|---|---|
| `vscode.workspace.workspaceFolders[*].uri.fsPath` | **REQUIRED root — luôn được đăng ký** | không phụ thuộc cấu hình |
| `sdlcAgents.workspace.workspaceRoots` (setting) | root **bổ sung** | 1 |
| `MCP_WORKSPACE_ROOTS` (env) | root **bổ sung** | 2 (fallback của setting) |

### 2.2 Các thay đổi cụ thể

| Vị trí | Thay đổi |
|---|---|
| `allowlist-mirror.ts:26-34` | `AllowlistMirrorSources` — 3 nguồn injectable (`workspaceFolders`, `settingRoots`, `envRoots`) |
| `allowlist-mirror.ts:36-53` | `readVscodeWorkspaceFolders()` — đọc `vscode.workspace.workspaceFolders` **per call**, không cache |
| `allowlist-mirror.ts:78-91` | `defaultSources` + `setAllowlistMirrorSources()` (test seam duy nhất, 1 lớp, không wrapper lồng) |
| `allowlist-mirror.ts:93-97` | `readRawEntries()` — **giữ nguyên** setting-first / env-fallback (chỉ áp cho phần *bổ sung*) |
| `allowlist-mirror.ts:99-108` | `readRequiredEntries()` — workspace folders đã mở (trim, bỏ rỗng, không throw) |
| `allowlist-mirror.ts:126-132` | `snapshot()` — cache key **gồm cả workspace-folder roots** ⇒ mở/đóng folder ⇒ cache tự invalidate |

### 2.3 Bất biến được giữ nguyên (không nới containment)

| Bất biến | Giữ ở đâu | Cách chứng minh |
|---|---|---|
| Message từ chối **byte-identical** | `worktree-trust/messages.ts:30-31` (không sửa) | test AC-2 assert `toBe(...)` trên message đầy đủ |
| Membership = **exact key**, không phải containment | `isRootAllowlisted()` (`set.has(...)`) | root ngoài mọi folder mở ⇒ vẫn từ chối (AC-2) |
| Realpath parity (OI-WT2) | `buildSnapshot()` lưu cả resolved + real | test junction (`realpath parity`) |
| Case-folding win32 (P7) | `foldKey()` | test uppercase trên win32 |
| UNC/device không bị realpath (SEC-WT-2) | `realOrNull()` | không đổi |
| Cache: realpath tính 1 lần / nguồn | `snapshot()` | cache key = `[extras, required]` |
| Setting trước env cho phần *bổ sung* | `readRawEntries()` | test AC-4 |

### 2.4 Ảnh hưởng (đã kiểm tra, không đổi kết quả)

- **Worktree-trust** (`worktree-open-folders.ts:73`): `isAllowlisted` giờ trả true cho chính workspace folder đang mở.
  Nhưng `trust-steps.ts:49-55` (`stepParent`) vốn đã accept khi parent repo **là open folder** ⇒ **kết quả accept
  không đổi**, chỉ đổi *nhánh* quyết định (allowlist vs open-folder). `stepTrustedPrefix`/`stepPlacement` dùng
  tập root ⇒ tập không đổi (open folder vốn đã nằm trong `openReal`).
- **`root-trust.ts:78-90`**: nhánh (c) "đã đăng ký trong allowlist" được check trước ⇒ đúng workspace folder sẽ
  mang nhãn `trustSource: "allowlist"` thay vì `"workspace_folder"`. Nhãn thay đổi, **kết quả admit không đổi**
  (thư mục con vẫn rơi vào nhánh (b) vì allowlist là exact-match).
- **Backend**: **không sửa** (SA4E-475 đã đúng). Backend vẫn là nguồn sự thật cho allowlist *cấu hình*.

---

## 3. Proof

### 3.1 Unit + integration mới (AC-1..AC-5) — file mới

`extension/src/services/__tests__/allowlist-mirror.workspace-folders.test.ts` — **12 test, PASS**:

| Test | AC | Nội dung |
|---|---|---|
| AC-1 base_dir = open folder | AC-1 | `isRootAllowlisted` true; `resolveWorkspacePath` ⇒ `ok`, `trustSource: "allowlist"` |
| AC-1 không có root bổ sung | AC-1 | folder vẫn được đăng ký khi setting + env rỗng |
| AC-3 folder thứ 2 | AC-3 | mọi folder đang mở đều được admit (multi-root window) |
| AC-2 root ngoài mọi folder | AC-2 | `isRootAllowlisted` false + message legacy **byte-identical** (`toBe`) |
| AC-4 setting > env | AC-4 | setting root được allow, env root bị bỏ qua khi setting có |
| AC-4 env fallback | AC-4 | env root được allow khi setting rỗng (đọc env thật qua `process.env`) |
| AC-5 cache invalidate | AC-5 | đổi folder (cùng reader, **không** reset cache) ⇒ membership đổi theo |
| AC-5 roots enumerate | AC-5 | `getExtensionAllowlistRoots()` bám theo folder đang mở |
| case-folding win32 | — | `isRootAllowlisted(FOLDER.toUpperCase())` true |
| realpath parity | — | spelling junction của folder mở được accept |
| **integration** AC-1 | AC-1 | `Base64ProxyService.proxyInput("mem_ingest_file", { file_path, base_dir })` ⇒ `content_base64` nạp, `file_path` resolve về `<open folder>/doc.md` (**đúng đường code của lỗi live**) |
| **integration** AC-2 | AC-2 | cùng lệnh với `base_dir` ngoài mọi folder ⇒ vẫn lỗi legacy |

### 3.2 Regression — 4 file AC-6 (không sửa 1 dòng)

```text
npx vitest run src/__tests__/backend-local-tools.base-dir.test.ts \
                 src/__tests__/base-dir-resolution.worktree.test.ts \
                 src/__tests__/backend-local-tools.worktree.test.ts \
                 src/__tests__/worktree-trust/worktree-units.test.ts
→ Test Files 4 passed (4) · Tests 41 passed (41)
```

### 3.3 Full suite + build + lint (`extension/`)

```text
npm run compile → exit 0 (tsc -p ./, 0 error)
npm run lint    → exit 0 (0 error, 71 warning — đều ở file có sẵn, KHÔNG có file của SA4E-476)
npm run test    → xem bảng bên dưới
```

| Lần chạy | Thời điểm | Kết quả |
|---|---|---|
| **Run #1** (sau khi có production fix + 10 test) | 02:12 | Test Files **846 passed \| 1 skipped (847)** · Tests **6511 passed \| 6 skipped (6517)** · 109.61 s · **0 failure** |
| **Run #2** (sau khi thêm 2 test integration) | 02:28 | Test Files 3 failed \| 845 passed \| 1 skipped (849) · Tests 2 failed \| 6516 passed \| 6 skipped (6524) · 113.15 s |
| **Run #3 — phạm vi SA4E-476** (file mới + 4 file AC-6) | 02:32 | Test Files **5 passed (5)** · Tests **53 passed (53)** · 12.76 s · **0 failure** |

#### Delta của 3 failure ở Run #2 — **KHÔNG do SA4E-476**

Cả 3 file fail đều nằm trong vùng WIP đang chạy của phiên agent khác (`extension/src/pi-workflow/**`), **không**
trong blast radius của SA4E-476:

| File fail | Bằng chứng độc lập với SA4E-476 |
|---|---|
| `src/pi-workflow/peer/__tests__/sa4e-454-dot82-verifier-brief.test.ts` | file **untracked** (`??`) — không tồn tại ở HEAD; import `../../../session-host/worker-findings-index.js` **chưa được tạo** ⇒ `Cannot find module` (WIP dang dở của phiên khác) |
| `src/pi-workflow/__tests__/sa4e-445-uat-followup-g.test.ts` | file **tracked và không bị sửa** (`git status` = rỗng) ⇒ fail do source `peer/finding-citations.ts` + `peer/source-matcher-anchors.ts` đang bị phiên khác sửa (`M`) |
| `src/pi-workflow/__tests__/sa4e-445-uat-part18-status.test.ts` | file **tracked và không bị sửa** ⇒ fail do `peer/delegation-quote-matched-spec.ts` đang bị phiên khác sửa (`M`) |

Bằng chứng không liên quan:
1. **Không import** gì từ allowlist mirror / `PathResolver` / `base_dir` (grep `allowlist|base-dir|baseDir|PathResolver`
   trên cả 3 file ⇒ **0 hit**).
2. **Run #1 lúc 02:12 đã GREEN (0 failure) với production fix của SA4E-476 đã nằm trong cây** ⇒ fix không gây fail.
3. Run #2 fail đúng lúc **phiên khác thêm/sửa file trong `extension/src/pi-workflow/**`** (10 file `M` + 2 file `??`).
4. Chạy **riêng 3 file đó** (02:33) ⇒ vẫn fail y hệt (`3 failed | 14 passed`), tái lập độc lập với phần còn lại của suite.

> ⇒ Không có failure tiền tồn nào của SA4E-476; 3 failure trên là **tiến độ WIP đồng thời của phiên khác**, nằm ngoài
> phạm vi và ngoài quyền sửa của ticket này (không sửa, không "nới" assertion để cho xanh).

### 3.4 Live

Xem `extension-mirror-live-transcript.md` (transcript đầy đủ, URL resolve runtime).

| Đường | Kết quả live |
|---|---|
| Backend code-intel MCP (port resolve từ process, `--port 48721`) | `{"status":"ingested","entries":1,...}` ⇒ nửa SA4E-475 đã live |
| Extension host (`.code-intel/settings.json` → `mcpUrl` 9183) | `PATH_REJECTED_OUTSIDE_ALLOWLIST: ... is not registered in the allowlist ...` ⇒ **extension host còn phục vụ code CŨ** |

> **Giới hạn (nói rõ, không tuyên bố live pass):** fix nằm trong `extension/src/services/allowlist-mirror.ts`
> ⇒ extension host phải **reload window** mới nạp. Agent **không** reload vì window đang chạy phiên agent khác
> (`agy.exe --hub`) trong cùng working tree. Thay vào đó đã chứng minh ở **unit + integration** trên **đúng đường
> code** sinh ra lỗi live (`Base64ProxyService.proxyInput` → `resolveWorkspacePath` → mirror).

---

## 4. File thay đổi

```text
extension/src/services/allowlist-mirror.ts                                        (M)
extension/src/services/__tests__/allowlist-mirror.workspace-folders.test.ts      (A)
documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/extension-mirror-fix.md     (A)
documents/KB-RAG-PIPELINE/evidence/path-boundary-fix/extension-mirror-live-transcript.md (A)
documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md                                 (M — append "Fix SA4E-476")
```

**Không sửa:** `backend/**` · `extension/src/pi-workflow/**` · `documents/SA4E-445/**` · `documents/SA4E-454/**` ·
`documents/KB-RAG-PIPELINE/STATUS.json` (WIP của phiên khác) · version `1.56.0` (không bump) · không push/tag/merge/publish.
