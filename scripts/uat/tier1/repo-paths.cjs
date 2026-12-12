// SA4E-445 — Tier-1 harness: đường dẫn chuẩn resolve từ VỊ TRÍ SCRIPT.
// Không hardcode path tuyệt đối ⇒ chạy được trên mọi máy / mọi cwd.
const path = require('node:path');

/** Repo root (scripts/uat/tier1/ → ../../..). */
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

/** Thư mục tier1 hiện tại. */
const TIER1_DIR = __dirname;

/** Fixture (golden + danh sách file). */
const FIXTURES_DIR = path.join(__dirname, 'fixtures');

/** Thư mục expected của ma trận scenario. */
const EXPECTED_DIR = path.join(FIXTURES_DIR, 'expected');

/** Golden LỊCH SỬ (bản chụp lần đo trên session r0 sống — KHÔNG tái lập được). */
const GOLDEN_FILE = path.join(FIXTURES_DIR, 'scorecard-golden-before.json');

/** Golden TÁI LẬP ĐƯỢC (sinh từ fixture session trong workspace). */
const GOLDEN_FIXTURE_FILE = path.join(FIXTURES_DIR, 'scorecard-golden-fixture.json');

/** Fixture session (workspace) — nguồn dữ liệu DUY NHẤT của ma trận scenario. */
const FIXTURE_ROOT = path.join(FIXTURES_DIR, 'session');

/** Fixture session KHÔNG có coordinator (dùng cho scenario fail-loud S11). */
const FIXTURE_NOCOORD_ROOT = path.join(FIXTURES_DIR, 'session-nocoord');

/** Danh sách file Part-18 đã đụng (mặc định cho dead-export-scan). */
const TOUCHED_LIST = path.join(FIXTURES_DIR, 'touched-part18-live.txt');

/** Evidence (log) của verify-tier1. */
const EVIDENCE_DIR = path.join(REPO_ROOT, 'documents', 'SA4E-445', 'evidence', 'tier1');

/** Nơi lưu gates-latest*.json (bằng chứng I1). */
const SCORECARDS_DIR = path.join(REPO_ROOT, 'documents', 'SA4E-445', 'scorecards');

module.exports = {
  REPO_ROOT, TIER1_DIR, FIXTURES_DIR, EXPECTED_DIR,
  GOLDEN_FILE, GOLDEN_FIXTURE_FILE, FIXTURE_ROOT, FIXTURE_NOCOORD_ROOT,
  TOUCHED_LIST, EVIDENCE_DIR, SCORECARDS_DIR,
};
