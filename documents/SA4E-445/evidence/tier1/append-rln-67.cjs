// SM tool — append RLN.md section 6.7 (follow-up P2 #3: test fixture leak fix).
// Usage: node append-rln-67.cjs <repoRoot>
// Đọc số đo THẬT từ scorecards/gates-latest.json (I1 evidence).
const fs = require('fs');
const path = require('path');

const root = process.argv[2] || path.resolve(__dirname, '..');
const doc = path.join(root, 'documents', 'SA4E-445');
const rlnPath = path.join(doc, 'RLN.md');
const gates = JSON.parse(fs.readFileSync(path.join(doc, 'scorecards', 'gates-latest.json'), 'utf8'));

const section = `
---

## 7. Addendum — Follow-up vá 4: rò rác test fixture vào repo (2026-12-05)

Sau khi phát hành vá 4, **3 file rác** đã xoá (theo yêu cầu P2 #3) **tái xuất hiện** trong \`extension/src/__tests__/\` ngay sau lần chạy full vitest của canonical gate ⇒ test đang **rò fixture vào repo** (và vào VSIX đã đóng gói).

### 7.1 Root cause (3 tầng)

| # | Nguyên nhân | Hệ quả |
|---|-------------|--------|
| 1 | Fixture \`TMP_DIR\` nằm **TRONG source tree** (\`__dirname/.tmp-local-tools\`) | Mỗi lần chạy test lại ghi fixture vào \`src/\` |
| 2 | \`backend-local-tools.symlink.test.ts\` **return sớm** khi OS không cho tạo symlink/junction ⇒ bỏ qua cleanup | File "outside" (\`secret.md\`) nằm **ngay trong repo** |
| 3 | \`provider.test.ts\` + \`envelopes.test.ts\` **không có** \`afterAll\` cleanup | \`parity.txt\` / \`int2*\` / \`sec01*\` / \`it09*\` lọt |

### 7.2 Cách sửa (đúng gốc — **không** hạ/skip test)

| Hạng mục | Thay đổi |
|----------|----------|
| Vị trí temp root | \`backend-local-tools.fixtures.ts\`: \`TMP_DIR\` **chuyển ra khỏi \`src/\`** → \`extension/.tmp-local-tools-<pid>\` (per-pid, không đụng nhau khi vitest chạy song song) + 2 helper \`ensureTmpDir()\` / \`cleanTmpDir()\` |
| Ràng buộc workspace | Lần 1 thử \`os.tmpdir()\` ⇒ **3 test FAIL** vì \`PathResolver\` chỉ resolve path **TRONG workspace** ⇒ phải giữ temp root **trong workspace nhưng ngoài \`src/\`** |
| Suite symlink | Thư mục "outside" → \`os.tmpdir()\` (mkdtemp) + dọn trong \`finally\` + **dọn cả khi tạo link thất bại** (graceful-skip path không để lại gì) + tách helper \`expectSymlinkBehaviour()\` |
| Suite provider | Thêm \`afterAll\` cleanup |
| Suite envelopes | Cleanup ở **cấp FILE** (file có **2 describe**, suite thứ 2 tạo lại temp root ⇒ cleanup cấp \`describe\` chạy quá sớm ⇒ rò) |
| Tách test (size gate) | \`it\` T-SEC01 (28 dòng) → file mới \`backend-local-tools.containment.test.ts\` — **assertion giữ nguyên**, chỉ đổi chỗ |
| \`.gitignore\` | Thêm \`extension/.tmp-local-tools-*/\` |

### 7.3 Bằng chứng verify (đo lại trên trạng thái cuối)

| Hạng mục | Kết quả |
|----------|---------|
| 6 suite liên quan | **44/44 PASS** · residue **rỗng** (cả \`extension/\` lẫn \`extension/src/__tests__/\`) |
| Typecheck extension / backend | **0 lỗi / 0 lỗi** |
| Full vitest | **${gates.testFilesTotal} file / ${gates.testPassed} pass / ${gates.testFailed} fail** |
| Size gate | **${gates.sizeViolations} vi phạm** / 41 file đã đụng (≤200 dòng/file, ≤20 dòng/hàm) |
| Canonical gate | \`verify-tier1.ps1 -Version 1.55.21\` (KHÔNG \`-SkipBuild\`, KHÔNG \`-SkipFullVitest\`) ⇒ **GATE_FAIL=0** |
| \`gates-latest.json\` | \`generatedAt=${gates.generatedAt}\` · \`testFailed=${gates.testFailed}\` · UTF-8 **không BOM** |

> **Lưu ý:** bản vá này **không** đụng công thức H/BENCH, **không** đụng \`BENCH.scopes\`, **không** gỡ \`mem_search\`, **không** hạ/skip test. Số đo đã chốt (\`scorecard-r0/r1/r2\`) **không đổi**; lần đo tiếp theo vẫn ghi \`scorecard-r3.json\`.
`;

let rln = fs.readFileSync(rlnPath, 'utf8');
if (rln.includes('## 7. Addendum — Follow-up vá 4')) {
  console.log('RLN §7 đã tồn tại — KHÔNG ghi đè (idempotent).');
} else {
  rln = rln.replace(/\s*$/, '') + '\n' + section;
  fs.writeFileSync(rlnPath, rln, 'utf8');
  console.log('RLN §7 đã ghi.');
}
