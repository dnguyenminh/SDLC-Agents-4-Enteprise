/**
 * Idempotent in-process boot migration that seeds multilingual EN/VI
 * `ACTION_PATTERN` entries into the shared `knowledge_entries` table (same KB
 * store as `LESSON_LEARNED`), so routing and discovery stay dynamic inside the
 * harness — zero standalone scripts, zero env tokens, zero canonical migration edits.
 */
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

export interface ActionPatternSeed {
  id: string;
  domain: 'kb' | 'code' | 'shell' | 'discovery' | 'peer';
  tool: string;
  summary: string;
  content: string;
  tags: string;
}

export const ACTION_PATTERN_SEEDS: readonly ActionPatternSeed[] = [
  {
    id: 'kb-ingest-folder',
    domain: 'kb',
    tool: 'kb_batch_index',
    summary: 'Ingest or index documents folder into Knowledge Base (KB)',
    content: [
      'Ingest all documents into KB. Index docs folder, markdown, PDF, BRD, FSD, TDD into knowledge base.',
      'Nạp tài liệu vào KB. Đẩy docs vô kho tri thức. Index giúp mấy file trong documents.',
      'Ingest tất cả tài liệu vào KB nhé. Nạp PDF vào knowledge base.',
      'Action: call kb_batch_index(action="start", dir="documents").',
    ].join('\n'),
    tags: 'action-pattern,domain:kb,tool:kb_batch_index,seed',
  },
  {
    id: 'kb-status-check',
    domain: 'kb',
    tool: 'kb_batch_index',
    summary: 'Check KB indexing job progress, status, and coverage scope',
    content: [
      'Check KB indexing status, progress, queue, running job, ok/skip/fail counts.',
      'Kiểm tra tiến độ index KB. Trạng thái job ingest tài liệu hiện tại. Xem job nào đang chạy.',
      'Action: call kb_batch_index(action="status") and compare SCOPE before starting a new job.',
    ].join('\n'),
    tags: 'action-pattern,domain:kb,tool:kb_batch_index,seed',
  },
  {
    id: 'kb-search-lookup',
    domain: 'kb',
    tool: 'mem_search',
    summary: 'Search KB documentation, API guides, procedures, and lessons learned',
    content: [
      'Where is the documentation for JWT auth? Search API usage, architecture guidelines, error codes in KB.',
      'Tài liệu hướng dẫn cấu hình ở đâu? Tìm bài học kinh nghiệm LESSON_LEARNED, quy trình, BRD/FSD/TDD trong KB.',
      'Action: call mem_search(query=..., type="LESSON_LEARNED" or default).',
    ].join('\n'),
    tags: 'action-pattern,domain:kb,tool:mem_search,seed',
  },
  {
    id: 'code-fix-bug',
    domain: 'code',
    tool: 'edit',
    summary: 'Fix bugs, compile errors, or failing tests in source code',
    content: [
      'Fix compile error, resolve bug, debug failing unit test, patch TypeScript/Python/Java code.',
      'Sửa lỗi compile trong file. Fix bug runtime. Debug test bị fail và sửa mã nguồn.',
      'Action: locate root cause and apply minimal fix via edit/write.',
    ].join('\n'),
    tags: 'action-pattern,domain:code,tool:edit,seed',
  },
  {
    id: 'code-refactor',
    domain: 'code',
    tool: 'edit',
    summary: 'Refactor, clean up, or optimize existing source code',
    content: [
      'Refactor controller, clean up duplicate code, optimize function performance, split oversized file.',
      'Làm thế nào để refactor đoạn code này? Tách file quá dài, tối ưu hiệu năng service.',
      'Action: preserve behavior, follow SOLID and <= 200 lines/file.',
    ].join('\n'),
    tags: 'action-pattern,domain:code,tool:edit,seed',
  },
  {
    id: 'code-search-symbol',
    domain: 'code',
    tool: 'code_search',
    summary: 'Find function, class, interface declarations in codebase',
    content: [
      'Where is class defined? Find function declaration, trace callers and callees, inspect repo map.',
      'Tìm class/hàm khai báo ở file nào? Tra cứu call graph và cấu trúc module trong source code.',
      'Action: call code_search / search_symbols / query_call_graph.',
    ].join('\n'),
    tags: 'action-pattern,domain:code,tool:code_search,seed',
  },
];

export interface ActionPatternSeedResult {
  inserted: number;
  updated: number;
  skipped: number;
}

/**
 * Idempotently ensures all `ACTION_PATTERN_SEEDS` exist and stay up to date in
 * `knowledge_entries` on server boot. Never throws — logs a warning on mismatch.
 */
export async function ensureActionPatternSeeds(
  adapter: DatabaseAdapter,
  logger: Logger,
  seeds: readonly ActionPatternSeed[] = ACTION_PATTERN_SEEDS,
): Promise<ActionPatternSeedResult> {
  const result: ActionPatternSeedResult = { inserted: 0, updated: 0, skipped: 0 };
  const now = new Date().toISOString();
  try {
    for (const seed of seeds) {
      const source = `system/action-patterns/${seed.id}`;
      const existing = await adapter.getAsync<{ id: number; content: string; summary: string; tags: string }>(
        'SELECT id, content, summary, tags FROM knowledge_entries WHERE source = ? LIMIT 1',
        [source],
      );
      if (!existing) {
        await adapter.runAsync(
          `INSERT INTO knowledge_entries
            (content, summary, type, tier, tags, source, scope, confidence, access_count, created_at, updated_at, archived, pinned)
           VALUES (?, ?, 'PROCEDURE', 'SEMANTIC', ?, ?, 'PROJECT', 1.0, 0, ?, ?, 0, 1)`,
          [seed.content, seed.summary, seed.tags, source, now, now],
        );
        result.inserted += 1;
        continue;
      }
      if (existing.content === seed.content && existing.summary === seed.summary && existing.tags === seed.tags) {
        result.skipped += 1;
        continue;
      }
      await adapter.runAsync(
        'UPDATE knowledge_entries SET content = ?, summary = ?, tags = ?, updated_at = ? WHERE id = ?',
        [seed.content, seed.summary, seed.tags, now, existing.id],
      );
      result.updated += 1;
    }
    if (result.inserted > 0 || result.updated > 0) {
      logger.info(result, '[action-patterns] Seeded/updated multilingual ACTION_PATTERN entries in KB');
    }
  } catch (err) {
    logger.warn({ err }, '[action-patterns] Boot seed skipped (non-fatal)');
  }
  return result;
}
