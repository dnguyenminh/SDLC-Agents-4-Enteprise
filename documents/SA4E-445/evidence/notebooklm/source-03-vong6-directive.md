# Source 03 — Prompt Triển khai Chốt cuối (Vòng 6 — 5 Trụ cột 16K)

> Trích từ NotebookLM "SA4E-445 — Giải pháp tổng thể 16K cho Small Model"
> Notebook: https://notebook.google.com/notebook/8d47859a-5539-4e6f-beef-a8d9b3af9006
> Trích xuất: 2026-12-06T17:52:39.984Z · nguồn: MCP notebooklm-mcp@2.0.0 (đã vá local: domain notebook.google.com + selector câu trả lời)

SA4E-445 — Prompt Triển khai Chốt cuối (Vòng 6 — 5 Trụ cột Kiến trúc 16K)
Mục tiêu không thương lượng: hệ thống PHẢI chạy sạch, ổn định và ĐẠT READY FOR USER UAT (kể cả G1B PASS và G4 >= 85%) NGAY TRÊN MODEL NHỎ 16K (qwen-text 9.2B, nCtx = 16,384) — KHÔNG nới lỏng bất kỳ tiêu chí gate nào và KHÔNG dựa vào tăng 32K.
Soi trực tiếp 21 worker + 2 Coordinator transcript của preuat-qwen16k-r3 (85ed1266, 0a8fb22d) đã xác định chính xác 5 nút thắt kiến trúc tự bóp cổ 16K (0/21 worker kết thúc tự nhiên dù maxIn chỉ 7,371/16,384, còn Coordinator ngốn 8,700/16,384 static overhead trước Turn 1). Triển khai ĐÚNG 5 trụ cột dưới đây, theo đúng chuẩn <= 200 dòng/file, <= 20 SLOC/hàm.
TRỤ CỘT 1 — Gỡ kẹp 5,500 tokens đang bóp cổ CHAT eviction của Worker trên 16K
Root cause: resolveEffectiveHistoryBudget() (extension/src/pi-workflow/session-host/session-eviction-hook.ts:28-42) đã thu hồi đúng ~9,000–9,900 tokens trống của 16K cho peer worker (usable 13,025 - static ~3,100). Nhưng session-eviction-budget.ts:129 truyền nhầm safe = memSafeThresholdTokens(opts) (bị kẹp 5,500 cho mem_search) vào performEviction(messages, opts, safe) → worker bị evict mất file lượt 1 ngay ở 75% × 5,500 = 4,125 tokens (~12.3K ký tự = ngay sau Turn 1!), gây ra dupRead = 1..5 ở 7/21 worker và maxIn không bao giờ quá 45% cửa sổ 16K.
Yêu cầu sửa đúng gốc trong extension/src/pi-workflow/session-host/session-eviction-budget.ts:
Bước 1 & Bước 3 (mem_search payload compaction): GIỮ NGUYÊN dùng safe = memSafeThresholdTokens(opts) (<= 5,500 trên 16K) để 1 kết quả mem_search không bao giờ nuốt lịch sử chat (bảo toàn 100% contract Vòng 2.5).
Bước 2 (CHAT / read_code_block eviction): dùng chatBudget = Math.max(MIN_CHAT_BUDGET_TOKENS, Math.min(opts.historyBudgetTokens, WORKER_16K_CHAT_BUDGET_CAP)) với WORKER_16K_CHAT_BUDGET_CAP = 8500 trên 16K (luôn dưới ngưỡng 70% headroom 9,117 và chừa > 7,000 tokens cho thinking + output; khi opts.historyBudgetTokens <= 5500 như ở Coordinator và các test Vòng 2.5, chatBudget vẫn giữ đúng opts.historyBudgetTokens → 0 hồi quy test cũ).
Test: kiểm tra sa4e-445-uat-vong25-replay-mem-budget-order.test.ts & sa4e-445-uat-part18-b-budget.test.ts, bổ sung test chứng minh worker 16K với historyBudgetTokens = 9500 giữ nguyên 2 lượt read_code_block (~5,000 tokens) không bị evict sớm trong khi mem_search vẫn bị nén theo ngưỡng 5,500.
TRỤ CỘT 2 — Ngừng giết oan Worker ở Turn 2 khi đọc chạm cuối file / đọc lại đoạn nhỏ
Root cause: Live 11-42-00-137 (tools=4, dupRead=0, in=5544) và 13-00-14-730 (tools=6, dupRead=0, in=6618) chết ngay Turn 2 trước khi kịp phân tích analyzer-declare.ts. Tại extension/src/pi-workflow/session-host/repetitive-guard-reads.ts:175-190, đọc trùng y hệt (identical) được chịu lỗi tới MAX_IDENTICAL_READS = 3, nhưng nhánh isFullyCovered(ranges, effective) (ví dụ Turn 1 đọc 1–100 trên file 88 dòng, Turn 2 hỏi tiếp 88–160 bị clamp về 88–88) lại gọi tripCoverage() → ctx.trip() HARD-ABORT CẢ SESSION NGAY LẦN ĐẦU TIÊN (count = 1).
Yêu cầu sửa đúng gốc trong repetitive-guard-reads.ts (và repetitive-guard-state.ts nếu cần bộ đếm coveredReadCounts theo file):
KHÔNG hard-abort ở lần covered/subset đầu tiên (count < MAX_COVERED_READS, đặt MAX_COVERED_READS = 3, đồng bộ với MAX_IDENTICAL_READS = 3).
Chỉ tripCoverage() khi worker lặp covered/subset read trên cùng file đạt >= MAX_COVERED_READS lần.
Giữ nguyên bảo vệ READ_THRASH (đọc past EOF lặp >= 3 lần) và MAX_IDENTICAL_READS = 3.
Test: cập nhật/bổ sung test trong sa4e-445-uat-aa1-aa7.test.ts (replay thật 1-88 rồi 88-160 không bị giết ở lần 1, lặp 3 lần vẫn bị chặn).
TRỤ CỘT 3 — Tinh gọn System Prompt Coordinator trên 16K (thu hồi +6,000 tokens bị rác static ăn mất)
Root cause: Live Coordinator 0a8fb22d: system sections = 26,778 ký tự (~6,695 tokens), riêng addendum = 20,388 ký tự (~5,097 tokens) chứa toàn bộ manual Jira Transition, DOCX/Draw.io Attachment (lặp 2 lần), 7 checklist BRD/FSD/TDD/STP/TEST-REPORT/UG/DPG, Code Intelligence Indexing manual — làm Coordinator mất 53% cửa sổ 16K (~8,700 tokens) trước Turn 1.
Yêu cầu sửa đúng gốc:
Tạo module mới extension/src/pi-workflow/peer/small-tier-coordinator-prompt.ts (<= 120 dòng) theo mẫu leaf-worker-prompt.ts:
COORDINATOR_16K_PREAMBLE (<= 500 ký tự — thay thế default preamble của Pi SDK trên tierSmall, tắt tools/rules/docs dài dòng giống LEAF_WORKER_PREAMBLE).
buildSmallTierCoordinatorPrompt(workspaceRoot, role) (<= 1,800 ký tự ≈ 450 tokens): chỉ giữ Role Separation, Strict Grounding & Anti-Fabrication, Citation Contract ([CONFIRMED] kèm file:line trên cùng dòng, giữ đủ mọi verified:true, NO FINDINGS là sạch không đưa vào GAPS), Language Rule (đúng ngôn ngữ yêu cầu gốc), và On-Demand KB rule (gọi mem_search nạp checklist Jira/BRD/FSD/TDD/STP/UG/DPG/Attach/Release khi user yêu cầu).
Nối tại create-host-context.ts + host-resources.ts: áp dụng khi opts.isPeerWorker !== true && tierSmall && (!opts.phase) && (!role || role === 'sm-agent' || role === 'coordinator'). Khi có opts.phase SDLC rõ ràng hoặc nCtx > 16384 giữ nguyên full prompt.
Bảo đảm static system sections của Coordinator 16K giảm từ 26,778 ký tự xuống <= 3,000 ký tự (giải phóng > 5,500 tokens ngay trên 16K).
TRỤ CỘT 4 — Chống <tool_call> rác ở Forced Turn + 1-shot Format Repair (KHÔNG nới lỏng guard)
Root cause: 5/5 worker bị [INCOMPLETE SYNTHESIS] ở Mẫu A & B (682589f6, 81b91496, 4f6cb231, 5c1357b3, 0fc8eadb) đều kết thúc stop=stop, thk=0 ở forced turn nhưng gõ raw <tool_call><function=...> dạng text.
Yêu cầu sửa đúng gốc:
Trong extension/src/pi-workflow/peer/worker-thinking-cap.ts (WORKER_SYNTHESIS_DIRECT_PROMPT): đổi "(or list your accepted submit_finding IDs)" → "(or list your accepted finding IDs)", thêm "NEVER emit <tool_call> or XML tags — output plain markdown text ONLY." Giữ nguyên mọi cụm test đang assert (Tools are DISABLED, NO accepted finding, FINDINGS: 0, Never invent a citation, FINDINGS: <n>).
Trong extension/src/pi-workflow/peer/worker-forced-turn.ts: sau lượt forced turn đầu tiên, nếu hasRawToolCallXml(forced.text) và sau khi strip XML report vẫn chưa hợp lệ (needsVerifiedReport), chạy tối đa 1 lượt Format-Repair ngắn (lockAllTools: true, disableThinking: true, prompt 3 dòng yêu cầu xuất thuần text hoặc FINDINGS: 0 chỉ dựa trên các file đã đọc). Nếu lượt Repair vẫn không hợp lệ → vẫn giữ nguyên rơi về [INCOMPLETE SYNTHESIS].
TRỤ CỘT 5 — Vá dứt điểm 3 lỗi P0 code thuần đã chứng minh ở vòng 5
P0-1 (extension/src/pi-workflow/session-host/coordinator-report-channel.ts): Mở rộng reportChannelText(collector) nhận thêm finalStepText và toolCalls. Khi (collector.toolCalls?.length ?? 0) > 0, PHẢI lấy collector.finalStepText ?? '' (CHỈ text sinh ra SAU tool-call cuối) — KHÔNG fallback về collector.text trước tool-call. Replay thật 0a8fb22d: pre-tool 113 ký tự + toolCalls [recall, recall] + finalStepText "" + stopReason "length" → reportChannelText trả "" → isTruncatedOrEmptyDraft trả true → deliverFallbackCoordinatorReport() chạy.
P0-2 (extension/src/pi-workflow/pi-workflow-adapter/stream-loop-continuation.ts): Trong loopContinuationOpts(ctx, signal): bật { disableThinking: true } ngay từ lần thinking-cap #1 của Coordinator (ctx.isCoordinator === true && (signal.abortOnCap === false || signal.loopReason === 'thinking_budget_exceeded')). KHÔNG khóa tool (worker_findings_recall giữ nguyên), KHÔNG ảnh hưởng worker.
P0-3 (extension/src/pi-workflow/peer/evidence-ledger.ts): Sửa saveLedger(file): dùng tên file tạm duy nhất target.{process.pid}.Date.now().{crypto.randomBytes(4).toString('hex')}.tmp, bọc fs.renameSync(tmp, target) với retry tối đa 5 lần (backoff đồng bộ ngắn cho mã lỗi Windows EPERM / EBUSY / EACCES), fallback fs.writeFileSync(target, payload, 'utf8') ở lần cuối, và dọn file .tmp trong finally.
Kiểm chứng & Điều kiện Nghiệm thu (BẮT BUỘC)
Ràng buộc cứng:
KHÔNG sửa benchmark.mjs, scorecard-r0/r1/r2.json, KHÔNG nới lỏng G1B, G4 >= 85%, hay INCOMPLETE SYNTHESIS.
Mọi file chạm <= 200 dòng, mọi hàm <= 20 SLOC (size-scan.cjs = 0 vi phạm).
KHÔNG git add / commit / reset / checkout.
Tầng 1 (Deterministic):
Unit tests + live-replay tests cho cả 5 trụ cột.
Mutation proof cho cả 5 trụ cột (revert từng trụ cột → test đỏ, restore byte-exact, 0 residue).
Canonical gate đầy đủ (không -SkipBuild, không -SkipFullVitest), build + cài VSIX + SHA-256 repo == installed byte-exact.
Tầng 2 (Live E2E chứng minh TRỰC TIẾP trên 16K — qwen-text 9.2B, nCtx = 16,384):
Chạy --mode full trên đúng qwen-text 16K, tag preuat-qwen16k-r4.
Báo cáo đầy đủ kèm bằng chứng transcript: Coordinator sections total chars & maxIn (input + cacheRead); Worker stats (natural finish, dupRead, guardAbort, EPERM, XML repair triggered & rescued); toàn bộ bảng Gate (H, ΔH, G1, G1B, G2, G3, G4, G5, I1..I3, CS/KB/RC/ENV, exit code) và trích đoạn delivered-report.json.
