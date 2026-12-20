/**
 * SA4E-461 Wave 2 — recall harness fixtures (AC2.11/AC2.1, TDD §7.3).
 *
 * A Vietnamese paraphrase question set (BRD O1: "không có từ khoá trùng với
 * tài liệu") over a seeded corpus — the questions use SYNONYMS of the target
 * entries, so lexical FTS struggles while the vector leg (ONNX multilingual)
 * carries the semantics. Gold labels map each question to its target entry.
 *
 * The corpus is synthetic but domain-plausible (SDLC knowledge base) — the
 * OFFICIAL measurement runs on the UAT seed corpus (QA execution); this
 * harness validates the mechanism + gives the preliminary signal.
 */
import type { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { makeHybridDb, seedProject } from './hybrid-test-fixtures.js';
import { EmbeddingService } from '../../../../../engine/parsers/embedding/EmbeddingService.js';
import { buildEmbeddingText } from '../../../vector/provenance.js';

/** One corpus entry — the knowledge item a question targets. */
export interface RecallCorpusEntry {
  readonly id: number;
  readonly content: string;
  readonly summary: string;
}

/** One paraphrase question + its gold target entry id. */
export interface RecallQuestion {
  readonly question: string;
  readonly goldEntryId: number;
}

/** The 24-entry Vietnamese corpus (ids 1..24). */
export const RECALL_CORPUS: readonly RecallCorpusEntry[] = [
  { id: 1, content: 'Quy trình phê duyệt yêu cầu thay đổi mã nguồn: mọi sửa đổi phải được nhóm trưởng xem xét và xác nhận trước khi hợp nhất vào nhánh chính.', summary: 'phê duyệt thay đổi mã nguồn' },
  { id: 2, content: 'Hướng dẫn triển khai ứng dụng lên môi trường kiểm thử: đóng gói artifact, chạy bộ kiểm tra tự động và kích hoạt phiên bản mới trên máy chủ thử nghiệm.', summary: 'triển khai môi trường kiểm thử' },
  { id: 3, content: 'Cách khôi phục cơ sở dữ liệu sau sự cố mất dữ liệu: dùng bản sao lưu gần nhất, kiểm tra tính toàn vẹn và replays nhật ký giao dịch.', summary: 'khôi phục cơ sở dữ liệu' },
  { id: 4, content: 'Nguyên tắc viết mã sạch và tránh lặp lại: tách hàm nhỏ, đặt tên rõ ràng và tái sử dụng thay vì sao chép đoạn mã.', summary: 'mã sạch và DRY' },
  { id: 5, content: 'Quy trình quản lý phiên bản với git: chiến lược branching với nhánh tính năng, nhánh phát hành và yêu cầu hợp nhất qua pull request.', summary: 'git branching strategy' },
  { id: 6, content: 'Hướng dẫn viết unit test cho module backend: cô lập thành phần, dùng mock cho phụ thuộc ngoài và kiểm tra cả nhánh lỗi.', summary: 'unit test backend' },
  { id: 7, content: 'Cách xử lý xung đột khi merge hai nhánh phát triển: xem xét từng đoạn khác biệt, giữ ngữ nghĩa đúng của cả hai và chạy lại kiểm thử.', summary: 'xử lý xung đột merge' },
  { id: 8, content: 'Nguyên tắc bảo mật khi lưu trữ khóa và mật khẩu: không bao giờ ghi thẳng vào mã nguồn, dùng vault hoặc biến môi trường được mã hóa.', summary: 'bảo mật khóa và mật khẩu' },
  { id: 9, content: 'Quy trình đánh giá bảo mật trước khi phát hành: quét lỗ hổng phụ thuộc, kiểm tra phân quyền và xem xét mã nguồn nhạy cảm.', summary: 'đánh giá bảo mật trước phát hành' },
  { id: 10, content: 'Hướng dẫn tối ưu truy vấn cơ sở dữ liệu chậm: phân tích kế hoạch thực thi, thêm chỉ mục phù hợp và tránh lấy thừa dữ liệu.', summary: 'tối ưu truy vấn chậm' },
  { id: 11, content: 'Cách thiết kế API REST nhất quán cho dịch vụ nội bộ: quy ước đặt tên tài nguyên, mã trạng thái chuẩn và phiên bản hóa endpoint.', summary: 'thiết kế API REST' },
  { id: 12, content: 'Nguyên tắc ghi log và giám sát hệ thống: log có cấu trúc, mức log phù hợp và cảnh báo khi chỉ số vượt ngưỡng.', summary: 'ghi log và giám sát' },
  { id: 13, content: 'Quy trình phản hồi sự cố production: thông báo kịp thời, cô lập nguyên nhân, khắc phục nhanh và viết postmortem không đổ lỗi.', summary: 'phản hồi sự cố production' },
  { id: 14, content: 'Hướng dẫn sử dụng docker compose cho môi trường dev: khai báo dịch vụ trong file cấu hình, mạng nội bộ và volume lưu trữ dữ liệu.', summary: 'docker compose môi trường dev' },
  { id: 15, content: 'Cách tổ chức tài liệu kỹ thuật trong kho lưu trữ: cấu trúc thư mục theo tính năng, mẫu tài liệu chuẩn và chỉ mục tìm kiếm.', summary: 'tổ chức tài liệu kỹ thuật' },
  { id: 16, content: 'Nguyên tắc review mã nguồn giữa các thành viên: phản hồi xây dựng, tập trung vào hành vi không phải con người và giới hạn kích thước thay đổi.', summary: 'review mã nguồn' },
  { id: 17, content: 'Hướng dẫn cấu hình CI/CD pipeline tự động: các bước build, kiểm thử, đóng gói và triển khai tự động khi có thay đổi trên nhánh.', summary: 'cấu hình CI/CD pipeline' },
  { id: 18, content: 'Cách quản lý dependencies và cập nhật thư viện: khóa phiên bản, kiểm tra lỗ hổng định kỳ và nâng cấp có kiểm thử hồi quy.', summary: 'quản lý dependencies' },
  { id: 19, content: 'Nguyên tắc thiết kế cơ sở dữ liệu quan hệ và chuẩn hóa: tách thực thể, tránh dư thừa và giữ toàn vẹn dữ liệu bằng khóa ngoại.', summary: 'thiết kế CSDL quan hệ' },
  { id: 20, content: 'Hướng dẫn viết tài liệu kỹ thuật cho người mới: ngôn ngữ đơn giản, ví dụ cụ thể và trình tự từng bước có thể làm theo.', summary: 'viết tài liệu cho người mới' },
  { id: 21, content: 'Cách đo lường hiệu năng ứng dụng với các chỉ số: thời gian phản hồi, thông lượng, sử dụng tài nguyên và percentile độ trễ.', summary: 'đo lường hiệu năng ứng dụng' },
  { id: 22, content: 'Quy trình chuyển giao và bàn giao dự án: nghiệm thu từng hạng mục, tài liệu vận hành và đào tạo người tiếp nhận.', summary: 'chuyển giao bàn giao dự án' },
  { id: 23, content: 'Nguyên tắc xử lý ngoại lệ và lỗi trong ứng dụng: bắt đúng chỗ, thông báo thân thiện với người dùng và không nuốt lỗi im lặng.', summary: 'xử lý ngoại lệ và lỗi' },
  { id: 24, content: 'Hướng dẫn kiểm tra tích hợp trước khi phát hành: chạy kịch bản end-to-end trên môi trường giống thật và xác nhận các tích hợp bên ngoài.', summary: 'kiểm tra tích hợp' },
];

/**
 * The 22-question Vietnamese paraphrase set — each question REPHRASES its
 * gold entry with synonyms (minimal lexical overlap with the TARGET entry;
 * overlap with other entries is realistic noise, not a flaw).
 */
export const RECALL_QUESTIONS: readonly RecallQuestion[] = [
  { question: 'làm thế nào để thông tin sửa đổi code được nhóm xác nhận trước khi hợp nhất?', goldEntryId: 1 },
  { question: 'các bước đưa phần mềm lên máy chủ thử nghiệm là gì?', goldEntryId: 2 },
  { question: 'lay lại dữ liệu bị mất từ bản backup như thế nào?', goldEntryId: 3 },
  { question: 'làm sao để code gọn gàng và không sao chép lặp lại?', goldEntryId: 4 },
  { question: 'chiến lược chia nhánh khi làm việc với git ra sao?', goldEntryId: 5 },
  { question: 'viết kiểm thử đơn vị cho phần backend cần lưu ý gì?', goldEntryId: 6 },
  { question: 'giải quyết va chạm code khi gộp hai nhánh như thế nào?', goldEntryId: 7 },
  { question: 'giữ bí mật và credentials an toàn ở đâu?', goldEntryId: 8 },
  { question: 'rà soát mối đe dọa an ninh trước khi ra mắt cần những gì?', goldEntryId: 9 },
  { question: 'cải thiện tốc độ truy vấn dữ liệu chậm bằng cách nào?', goldEntryId: 10 },
  { question: 'xây dựng giao tiếp API nội bộ theo quy ước nào?', goldEntryId: 11 },
  { question: 'theo dõi và ghi lại hoạt động hệ thống cần nguyên tắc gì?', goldEntryId: 12 },
  { question: 'xử lý sự cố đang chạy trên production và rút kinh nghiệm ra sao?', goldEntryId: 13 },
  { question: 'dùng container cho môi trường phát triển triển khai thế nào?', goldEntryId: 14 },
  { question: 'sắp xếp kho tài liệu nội bộ sao cho dễ tìm?', goldEntryId: 15 },
  { question: 'góp ý code cho đồng nghiệp cần nguyên tắc gì?', goldEntryId: 16 },
  { question: 'tự động hóa quy trình build và xuất bản thiết lập ra sao?', goldEntryId: 17 },
  { question: 'kiểm soát các gói thư viện bên ngoài và nâng cấp chúng thế nào?', goldEntryId: 18 },
  { question: 'bố cục bảng biểu quan hệ sao cho chuẩn mực?', goldEntryId: 19 },
  { question: 'soạn tài liệu hướng dẫn cho cộng sự mới viết sao cho dễ hiểu?', goldEntryId: 20 },
  { question: 'đo tốc độ và tài nguyên tiêu thụ của phần mềm bằng chỉ số nào?', goldEntryId: 21 },
  { question: 'nghiệm thu và trao lại dự án cho nhóm khác cần những bước nào?', goldEntryId: 22 },
];

/** The recall metrics of one harness run. */
export interface RecallMetrics {
  readonly total: number;
  readonly recallAt10: number;
  readonly recallAt5: number;
  readonly baselineRecallAt10: number;
  readonly baselineRecallAt5: number;
  readonly deltaAt10: number;
  readonly misses: RecallQuestion[];
  readonly baselineMisses: RecallQuestion[];
}

/**
 * Seed the recall corpus into a fresh in-memory hybrid DB — with REAL ONNX
 * embeddings (recipe A: `${summary} ${content}`, the shipped ingest recipe):
 * the vector leg must compare the query embedding against the ACTUAL semantic
 * space of the corpus, not pseudo-random fixture vectors.
 */
export async function seedRecallCorpus(): Promise<{ db: SqliteAdapter; entryIds: number[] }> {
  const db = await makeHybridDb();
  const entries = RECALL_CORPUS.map((entry) => ({
    content: entry.content, summary: entry.summary, type: 'CONTEXT',
  }));
  const seeded = await seedProject(db, 'proj-recall', entries);
  const embedder = EmbeddingService.getInstance();
  for (let i = 0; i < RECALL_CORPUS.length; i++) {
    const entry = RECALL_CORPUS[i];
    const { vector } = await embedder.generateEmbeddingDetailed(buildEmbeddingText(entry.summary, entry.content));
    const buffer = Buffer.from(new Float32Array(vector).buffer);
    await db.runAsync('UPDATE knowledge_chunk_vector SET embedding = ? WHERE chunk_id = ?', [buffer, seeded.chunkIds[i]]);
  }
  return { db, entryIds: seeded.entryIds };
}

/** Recall@k = fraction of questions whose gold entry lands in the top-k. */
export function computeRecall(
  questions: readonly RecallQuestion[],
  rankedByQuestion: ReadonlyMap<string, readonly number[]>,
  k: number,
): { recall: number; misses: RecallQuestion[] } {
  let hits = 0;
  const misses: RecallQuestion[] = [];
  for (const q of questions) {
    const ranked = rankedByQuestion.get(q.question) ?? [];
    if (ranked.slice(0, k).includes(q.goldEntryId)) hits++;
    else misses.push(q);
  }
  return { recall: questions.length === 0 ? 0 : hits / questions.length, misses };
}
