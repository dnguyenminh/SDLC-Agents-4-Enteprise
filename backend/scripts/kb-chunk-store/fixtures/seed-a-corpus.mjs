/**
 * seed-a-corpus.mjs — the SEED-A corpus spec of the official recall gate.
 *
 * SA4E-461 BR-W2-16 (TDD §5.8.3). The content spec comes from the APPROVED
 * question set `documents/SA4E-461/test-data/paraphrase-questions.csv`
 * (`doc_key_terms` + `notes` + `target_source_file`) — every doc carries its
 * key terms and each heading section covers the topic the CSV notes assign
 * to that chunk. The generic governance sentences are deterministic padding
 * that brings each section into the 2-chunk window of the governed chunker
 * (probe-verified: normalized length ~2200-3000 => exactly 2 chunks); the
 * seed script ASSERTS the contract at runtime (2 chunks/doc — abort LOUD).
 */

/** The deterministic filler pool — domain-plausible SDLC governance text. */
const FILLER_POOL = [
  'Quy trình quản trị tri thức yêu cầu mọi thay đổi nội dung đều phải đi qua bước kiểm duyệt trước khi được index vào kho tìm kiếm.',
  'Nhóm vận hành ghi lại nhật ký thay đổi theo từng phiên bản để có thể truy xuất nguồn gốc khi xảy ra sự cố về dữ liệu.',
  'Việc xác minh sao lưu trước khi thao tác là bắt buộc đối với mọi môi trường chia sẻ, kể cả môi trường thử nghiệm nội bộ.',
  'Các chỉ số sức khỏe của kho vector được đo định kỳ và so sánh với ngưỡng đã phê duyệt trong tài liệu vận hành.',
  'Mọi truy vấn tìm kiếm đều phải gắn với phạm vi dự án của người gọi để tránh rò rỉ dữ liệu giữa các nhóm làm việc.',
  'Quản lý phiên bản mô hình nhúng đảm bảo rằng vector của tài liệu và vector của truy vấn nằm trong cùng một không gian.',
  'Khi một thành phần tìm kiếm gặp lỗi, hệ thống chuyển sang phương án dự phòng và ghi log cảnh báo thay vì trả kết quả im lặng.',
  'Tài liệu vận hành phải mô tả rõ thứ tự các bước hoàn tác để người trực có thể hành động nhanh khi sự cố xảy ra.',
];

/**
 * The 8 SEED-A docs — `file`/`keyTerms`/section topics follow the CSV spec
 * (PQ-01..PQ-22 gold labels SEED-A-DOC01-CH01..SEED-A-DOC08-CH02).
 */
export const SEED_A_DOCS = [
  {
    docKey: 'SEED-A-DOC01', file: 'docs/runbooks/kb-rollback.md',
    title: 'Runbook khôi phục kho tri thức sau sự cố',
    keyTerms: 'khôi phục; phiên bản trước; migration; rollback; sự cố',
    sections: [
      { label: 'CH01', heading: 'Quy trình khôi phục an toàn sau sự cố', core: 'Khi bản nâng cấp vừa hoàn tất mà hệ thống rối tung, quy trình quay về trạng thái cũ an toàn được tiến hành theo runbook này: dừng các tác vụ ghi, xác định phiên bản trước ổn định nhất và khôi phục theo trình tự có kiểm soát.' },
      { label: 'CH02', heading: 'Các bước hoàn tác cụ thể', core: 'Trình tự hoàn tác an toàn gồm các bước cụ thể: xác minh bản sao lưu gần nhất, dừng writer, khôi phục cơ sở dữ liệu về phiên bản trước, rollback các migration đã áp dụng và xác minh toàn vẹn dữ liệu trước khi mở lại dịch vụ.' },
    ],
  },
  {
    docKey: 'SEED-A-DOC02', file: 'docs/guides/token-budget.md',
    title: 'Hướng dẫn ngân sách token và giới hạn độ dài',
    keyTerms: 'ngân sách token; budget; giới hạn độ dài; cắt ngắn',
    sections: [
      { label: 'CH01', heading: 'Thu gọn văn bản vượt quá mức cho phép', core: 'Nếu khối văn bản vượt quá mức cho phép thì hệ thống tự động thu gọn bằng cách cắt ngắn theo các mức công bố: giữ lại ý chính, loại bỏ phần lặp và ghi nhận mức thu gọn để truy xuất khi cần.' },
      { label: 'CH02', heading: 'Progressive disclosure — giảm dần mức chi tiết', core: 'Khi giới hạn cấp phát bị vượt quá, phần thừa được xử lý theo cơ chế progressive disclosure: giảm mức chi tiết từng bậc thay vì bỏ hẳn nội dung, nhờ đó thông tin cốt lõi luôn được giữ lại.' },
    ],
  },
  {
    docKey: 'SEED-A-DOC03', file: 'docs/guides/embedding-model.md',
    title: 'Hướng dẫn mô hình nhúng và đồng bộ vector',
    keyTerms: 'mô hình nhúng; embedding; 384 chiều; ONNX; đồng bộ model',
    sections: [
      { label: 'CH01', heading: 'Không trộn vector từ hai mô hình nhúng khác nhau', core: 'Không được phép trộn lẫn các vector sinh ra bởi hai công cụ khác nhau khi đem chúng ra so sánh độ gần: phép so sánh chỉ hợp lệ khi hai vector cùng tuân thủ một mô hình contract — cùng mô hình nhúng, cùng số chiều 384 và cùng backend ONNX.' },
      { label: 'CH02', heading: 'Vì sao không gian vector khác nhau không so sánh được', core: 'Hai loại vector đến từ hai chương trình khác nhau nằm trong hai không gian vector khác nhau: các trục chiều không có ý nghĩa chung nên cosine similarity giữa chúng vô nghĩa; đồng bộ model là điều kiện bắt buộc để so sánh hợp lệ.' },
    ],
  },
  {
    docKey: 'SEED-A-DOC04', file: 'docs/runbooks/vector-degrade.md',
    title: 'Runbook xử lý gián đoạn tìm kiếm vector',
    keyTerms: 'gián đoạn; tìm kiếm từ vựng; lexical; dự phòng; degrade',
    sections: [
      { label: 'CH01', heading: 'Cơ chế dự phòng lexical-only khi tìm kiếm ngữ nghĩa gián đoạn', core: 'Khi bộ phận tìm hiểu ngữ nghĩa ngừng phản hồi, người dùng vẫn còn cách tra cứu tài liệu bằng tìm kiếm từ vựng: hệ thống chuyển sang phương án dự phòng lexical-only và đánh dấu trạng thái degrade cho phiên tìm kiếm đó.' },
      { label: 'CH02', heading: 'Ghi nhận degrade và thông báo cho người vận hành', core: 'Trạng thái degrade được ghi nhận ở đâu: cờ degrade gắn kèm kết quả tìm kiếm và được ghi vào log hệ thống kèm cảnh báo, nhờ đó người vận hành biết hệ thống đang chỉ tra cứu theo từ khoá chứ không phải theo ngữ nghĩa.' },
    ],
  },
  {
    docKey: 'SEED-A-DOC05', file: 'docs/guides/tenant-isolation.md',
    title: 'Hướng dẫn cách ly dữ liệu giữa các dự án',
    keyTerms: 'cách ly; dự án; tenant; dữ liệu chéo',
    sections: [
      { label: 'CH01', heading: 'Bảo đảm tuyệt đối không lộ dữ liệu chéo giữa các nhóm', core: 'Để bảo đảm tuyệt đối rằng bí mật của nhóm này không bao giờ lộ sang nhóm khác trong lúc tra cứu, nguyên tắc fail-closed được áp dụng: truy vấn thiếu phạm vi dự án bị từ chối hoàn toàn thay vì trả về dữ liệu chung.' },
      { label: 'CH02', heading: 'Predicate per project — ranh giới cách ly', core: 'Ranh giới bảo vệ thông tin của tổ hợp này khỏi tổ hợp khác là predicate per project: mọi truy vấn đọc được gắn điều kiện theo dự án của người gọi từ ngữ cảnh tin cậy, nên dữ liệu chéo không bao giờ lọt vào kết quả.' },
    ],
  },
  {
    docKey: 'SEED-A-DOC06', file: 'docs/guides/context-packaging.md',
    title: 'Hướng dẫn đóng gói ngữ cảnh và nhãn nguồn',
    keyTerms: 'đóng gói ngữ cảnh; nhãn nguồn; trích dẫn; budget',
    sections: [
      { label: 'CH01', heading: 'Thông tin mỗi đoạn context phải mang theo', core: 'Mỗi đoạn tư liệu được đưa vào câu trả lời cần mang theo nhãn nguồn và thông tin trích dẫn để lần ngược về tài liệu ban đầu: tệp gốc, đoạn trích và phạm vi dự án của nguồn.' },
      { label: 'CH02', heading: 'Source label schema', core: 'Source label schema quy định chính xác các trường phải có trên từng mảnh context khi đóng gói theo budget: định danh tài liệu, vị trí đoạn, ngày index và người tạo — đủ để sau này chỉ ra chính xác đoạn nào đã được dùng để trả lời.' },
    ],
  },
  {
    docKey: 'SEED-A-DOC07', file: 'docs/runbooks/migration-guard.md',
    title: 'Runbook guard cho migration và môi trường sản xuất',
    keyTerms: 'migration; guard; môi trường sản xuất; zero-write',
    sections: [
      { label: 'CH01', heading: 'Ngăn ghi thẳng vào cơ sở dữ liệu thật khi thử nghiệm', core: 'Quy trình ngăn cản việc ghi thẳng vào cơ sở dữ liệu thật khi đang thử nghiệm bắt đầu từ bước xác nhận đích cơ sở dữ liệu: mọi thao tác migration phải đo tên cơ sở dữ liệu thực tế và chỉ chạy trên môi trường được phép.' },
      { label: 'CH02', heading: 'Guard KB_CHUNK_PROD_NOT_ALLOWED — zero-write trên prod', core: 'Cơ chế chặn đứng thao tác ghi trực tiếp lên kho dữ liệu chính trong lúc kiểm thử là guard từ chối với mã lỗi dành riêng cho môi trường sản xuất: mọi lệnh ghi bị từ chối ngay trước khi chạm tới cơ sở dữ liệu, đảm bảo zero-write.' },
    ],
  },
  {
    docKey: 'SEED-A-DOC08', file: 'docs/guides/recall-eval.md',
    title: 'Hướng dẫn đo lường recall trên bộ câu hỏi paraphrase',
    keyTerms: 'recall; đo lường; bộ câu hỏi; paraphrase',
    sections: [
      { label: 'CH01', heading: 'Đánh giá việc tìm đúng tài liệu cho câu hỏi diễn đạt khác', core: 'Cách đánh giá việc hệ thống tìm đúng tài liệu cho những câu hỏi viết khác đi nhưng vẫn cùng nghĩa là đo recall trên một bộ câu hỏi paraphrase đã được phê duyệt: mỗi câu hỏi gắn với tài liệu đích và độ đo cho biết tỷ lệ câu hỏi tìm trúng đích.' },
      { label: 'CH02', heading: 'Recall@k methodology', core: 'Chỉ số chứng minh việc diễn đạt theo nhiều cách khác nhau vẫn tìm ra đúng tư liệu đích là recall@10 và recall@5so với baseline chỉ tra từ khoá: delta giữa hai phương pháp và số câu hỏi trượt là các số liệu methodology chính.' },
    ],
  },
];

/**
 * Build the markdown text of one doc — 2 heading sections, each padded to the
 * 2-chunk window (~1200 chars/section => ~2500 normalized => exactly 2 chunks
 * with the governed chunker; the seed script asserts the contract at runtime).
 */
export function buildDocText(doc, sectionTargetChars = 1200) {
  let text = `# ${doc.title}\n\n`;
  let cursor = 0;
  for (const section of doc.sections) {
    let body = `${section.core} `;
    while (body.length < sectionTargetChars) {
      body += `${FILLER_POOL[cursor % FILLER_POOL.length]} `;
      cursor++;
    }
    text += `## ${section.heading}\n\n${body.trim()}\n\n`;
  }
  return text;
}

/**
 * The isolation markers (MAT-A / MAT-B per `isolation-fixtures.csv`) — small
 * content (~200 chars => ONE chunk per entry), 50 entries per project.
 */
export function isolationEntries(marker, projectId, count = 50) {
  return Array.from({ length: count }, (_, index) => {
    const id = `${marker}-${String(index + 1).padStart(2, '0')}`;
    return {
      label: id,
      summary: `Tài liệu cách ly ${id}`,
      content: `Nội dung bí mật ${id} — tài liệu cách ly dành riêng cho dự án ${projectId}. `
        + `Marker ${id}. Phần nội dung này phục vụ kiểm thử cách ly tenant và không chia sẻ với dự án khác.`,
    };
  });
}
