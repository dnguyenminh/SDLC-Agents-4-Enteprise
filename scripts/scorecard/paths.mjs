// SA4E-445 — Đường dẫn tuyệt đối của script.
// Resolve bằng import.meta.url ⇒ chạy được từ MỌI cwd (không dựa vào process.cwd()).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Repo root (scripts/scorecard/ → ../..). */
export const REPO = path.resolve(HERE, '..', '..');

/** Thư mục scorecard mặc định (KHÔNG phụ thuộc --repo-root — giữ nguyên hành vi cũ). */
export const OUT_DIR = path.join(REPO, 'documents', 'SA4E-445', 'scorecards');

/** Đường dẫn RELATIVE tới repo root (dấu "/" — ổn định giữa mọi OS). */
export const relPath = (repoRoot, abs) => path.relative(repoRoot, abs).split(path.sep).join('/');
