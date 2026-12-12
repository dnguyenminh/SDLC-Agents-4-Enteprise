## #1 Q: How do Pillars 1 and 2 work together to prevent worker aborts?

Live transcript analysis showed that 20 out of 21 workers were forcibly terminated before finishing naturally, with 9 workers aborted specifically by repetitive read or coverage guards—even though worker context usage peaked at only 3,424 to 7,371 tokens (at most 45% of the 16K window)
1
.
Pillars 1 and 2 operate as a complementary two-layer defense that stops worker aborts by addressing both the root cause of repeated reads and the hair-trigger guard mechanism:
The Domino Effect Causing Worker Aborts
Before the fix, worker failures followed a destructive sequence
2
3
:
Premature Eviction: In session-eviction-budget.ts, the eviction logic accidentally clamped the worker chat budget to safe = 5,500 tokens (a threshold meant solely for mem_search payloads) instead of using the available ~9,925 tokens
2
.
Memory Loss at Turn 2: This clamped threshold triggered evictToolResultsByScore at 75% of 5,500 = 4,125 tokens (~12,375 characters)
2
. After the initial prompt and just two read_code_block calls, files read in Turn 1 were wiped and marked [evicted]
2
.
Repeated Reads (dupRead): Workers forgot what they had just inspected and re-requested the same files/lines 1 to 5 times
1
2
.
Instant Hard-Abort: If a worker re-verified a section or read past the end of a file (such as requesting lines 88–160 on an 88-line file like PegaRuleSimulator.ts), the range was clamped (to 88–88) and flagged as isFullyCovered
3
. repetitive-guard-reads.ts called tripCoverage(), which instantly killed the entire worker session on attempt 1 (count = 1), aborting workers right as they reached bug-bearing files (such as analyzer-declare.ts)
3
.
How Pillars 1 and 2 Work Together
Component
	
Pillar 1 (Upstream Defense)
	
Pillar 2 (Downstream Defense)


Target Area
	
session-eviction-budget.ts
2
4
	
repetitive-guard-reads.ts & repetitive-guard-state.ts
3
5


Role in Defense
	
Eliminates the cause of duplicate reads by keeping files in active memory across turns
2
4
.
	
Stops unfair aborts when the model re-verifies code or checks file boundaries up to EOF
3
5
.


Mechanism
	
<ul><li>Preserves safe <= 5,500 strictly for mem_search payloads to stop KB results from swallowing chat history
4
6
.</li><li>Raises the worker chat budget to 8,500 tokens (WORKER_16K_CHAT_BUDGET_CAP = 8500), elevating the eviction trigger from 4,125 to 6,375 tokens
4
6
.</li></ul>
	
<ul><li>Replaces the instant, single-strike hard abort with a file-specific tolerance threshold: MAX_COVERED_READS = 3
5
7
.</li><li>Harmonizes covered-read tolerance with identical read tolerance (MAX_IDENTICAL_READS = 3)
3
5
.</li></ul>


Direct Impact
	
Workers retain 2 to 3 complete files in context, preventing Turn 1 code from being marked [evicted] and eliminating memory-loss-driven re-reads
4
6
.
	
Probing past EOF or checking a subset of code no longer triggers a hard-abort on attempt 1; the guard trips only if the worker enters a genuine loop of 3+ covered reads
5
7
.
Summary of Combined Protection
Pillar 1 ensures the worker has memory: It provides sufficient headroom (raising the eviction point to 6,375 tokens) so that the worker does not forget files read in previous turns
2
4
.
Pillar 2 ensures the worker has tolerance: If the worker still decides to probe file boundaries (EOF) or re-examine code lines, the runtime tolerates up to 3 attempts rather than terminating the session on the very first read
3
5
.
Together, they guarantee workers complete multi-turn code analysis without being prematurely cut off by the runtime
1
more_horiz
.
🎯 Would you like to explore how Pillar 4 complements this in the final forced turn by rescuing workers that emit raw XML tool calls?
keep_pin
Save to note
copy
thumb_up
thumb_down

## #2 Q: How do the four gate and circuit breaker mechanisms work?

Thoughts
expand_more
To prevent developers and AI agents from becoming trapped in endless modification cycles that continually patch deterministic code in response to minor, stochastic variations of a small model (qwen-text 9.2B), the architecture enforces four gate and circuit breaker mechanisms in live-e2e-gate-criteria.mjs and the development workflow
1
:
1. Bifurcated Gate Verdict: Gate A vs. Gate B
Historically, any failed metric was reported as a generic failure, misleading AI agents into modifying codebase logic to "fix" what was actually random model variance
1
. The gate criteria strictly decouple the verdict into two distinct layers
1
:
Gate A — System Integrity (100% Deterministic):
Scope: Evaluates core system invariants and runtime reliability (COORD, G1, G1B, I1, I2, I3, HV, IDX, CS, KB, RC, ENV, and 0 EPERM)
1
.
Verdict: A failure here indicates an unambiguous code defect, immediately exiting with exit 1 (CODE FAIL)
1
.
Gate B — Model Quality Evaluation (Stochastic):
Scope: Assesses probabilistic generative metrics (G2, G3, G4_MODEL, and ΔH)
1
.
Verdict: If Gate A is 100% green and only Gate B shows dips, the system issues exit 3 (MODEL/EVAL WARN) instead of flagging a code failure
1
. This prevents the AI from falsely diagnosing infrastructure bugs and churning working code
1
.
2. Splitting G4 into G4_CODE and G4_MODEL
The worker completion gate (G4) was previously tracked as a single aggregated percentage, conflating system-level crashes with prompt adherence issues
1
2
. It is split into two independent measurements
1
:
G4_CODE (Hard Gate = 100%): Enforces flawless platform execution, requiring 0 Windows EPERM crashes, 0 HTTP 400 errors, 0 false citation rejections, and 0 deadlocks
1
.
G4_MODEL (Stochastic Metric): Measures the rate at which the small model naturally concludes synthesis and adheres to output formats without falling back to recovery turns
1
.
Code audits and bug fixes are only permitted when G4_CODE drops below 100%
1
.
3. Parameter Pinning & Median-of-3 Evaluation
Single-run benchmarks (N=1) suffer from ±10–15 points of artificial noise, causing teams to reactively rewrite code that was working properly
1
. The framework establishes two experimental controls
1
:
Parameter Pinning: Fixes runtime temperature to 0 (temperature = 0) and locks a deterministic seed on llama-server
1
.
Median-of-3 Regression Testing: Evaluates performance regressions using the median score across three runs (N=3) to smooth out probabilistic fluctuations before drawing any architectural conclusions
1
.
4. Git Checkpoint Discipline & The 2-Round Circuit Breaker
To prevent code destabilization across iterative testing
1
:
Git Checkpoint Cadence: Every small patch that passes Tier 1 (deterministic unit tests, live-replay tests, and 100% mutation proofs) must be committed to an isolated checkpoint branch immediately, preventing over 100 uncommitted files from accumulating across cycles
1
3
.
Two-Round Circuit Breaker: Imposes a strict hard limit of at most 2 code-fix rounds per iteration
1
. If Gate A is 100% green, the circuit breaker trips and explicitly forbids the AI from initiating further code modification cycles solely to chase stochastic metrics in Gate B on a small model
1
.
🧪 We could also review the Tier 1 mutation proof requirements to see how each pillar is verified with zero residue before running Tier 2 live benchmarks.
keep_pin
Save to note
copy
thumb_up
thumb_down

## #3 Q: How does Pillar 1 separate chat and mem_search budgets?

Thoughts
expand_more
Pillar 1 (Trụ cột 1) separates the chat and mem_search eviction budgets by implementing a dual-threshold mechanism within extension/src/pi-workflow/session-host/session-eviction-budget.ts
1
2
.
Instead of routing all eviction decisions through a single threshold, the eviction pipeline splits into distinct paths based on the payload type
1
2
:
1. Steps 1 & 3: Preserving the safe Cap for mem_search Payloads
The Threshold: Retains safe = memSafeThresholdTokens(opts) (clamped at ≤ 5,500 tokens on 16K)
1
2
.
The Purpose: It applies strictly to compressing and compacting mem_search Knowledge Base retrieval results
1
2
.
The Protection: This ensures that returning large chunks of documentation or Knowledge Base entries will never expand uncontrollably to swallow the conversation history
1
2
.
2. Step 2: Introducing a Dedicated chatBudget for Code & History
The Formula: For chat history and file-reading tool outputs (such as read_code_block), the routine introduces a separate budget calculation
1
2
: 
chatBudget=max(MIN_CHAT_BUDGET_TOKENS,min(opts.historyBudgetTokens,WORKER_16K_CHAT_BUDGET_CAP))
 where WORKER_16K_CHAT_BUDGET_CAP = 8500 on 16K environments
1
2
.
Reclaiming Unused Capacity: The context budget resolver (resolveEffectiveHistoryBudget) calculates that leaf workers—having a very compact static prompt of only ~278 tokens—reclaim ~9,000 to 9,925 tokens of free history space
2
3
.
Elevating the Eviction Trigger: Rather than prematurely triggering at 4,125 tokens (75% of 5,500), chatBudget allows the 75% eviction trigger (evictToolResultsByScore) to rise to 6,375 tokens (75% of 8,500)
1
more_horiz
.
Safe Operating Ceiling: A 6,375-token trigger sits safely beneath the 70% headroom ceiling of 9,117 tokens, preserving over 7,000 tokens exclusively for model thinking and response generation
1
2
.
3. Preserving Zero Regression on Legacy Tests
When opts.historyBudgetTokens <= 5500 (such as in the Coordinator context or legacy Round 2.5 replay test suites), chatBudget continues to evaluate directly to opts.historyBudgetTokens
1
2
.
This prevents any behavioral divergence or regressions in existing regression test suites while unlocking the expanded capacity for workers
1
2
.
Summary of Budget Separation
Metric / Mechanism
	
mem_search KB Budget (Steps 1 & 3)
	
Worker Chat / Code Budget (Step 2)


Applied File/Scope
	
session-eviction-budget.ts
	
session-eviction-budget.ts


Applied Payload
	
mem_search Knowledge Base results
1
2
	
Chat messages & read_code_block results
1
2


Budget Ceiling
	
safe <= 5,500 tokens
1
2
	
chatBudget = 8,500 tokens
1
2


Eviction Trigger
	
4,125 tokens (75% of 5,500)
1
3
	
6,375 tokens (75% of 8,500)
1
2


Architectural Role
	
Prevents KB results from overflowing history
1
2
	
Retains 2–3 full files across turns without [evicted] data loss
1
2
🧪 We could also review the unit test specifications in sa4e-445-uat-vong25-replay-mem-budget-order.test.ts to see how this dual-budget contract is validated against test regressions.
keep_pin
Save to note
copy
thumb_up
thumb_down

## #4 Q: How does Pillar 3 shrink the Coordinator static prompt?

Thoughts
expand_more
Pillar 3 (Trụ cột 3) shrinks the Coordinator’s static prompt by replacing a bloated, monolithic system prompt with a lightweight preamble and offloading heavy SDLC and Jira documentation to on-demand Knowledge Base retrieval
1
2
.
1. The Root Cause of Coordinator Prompt Bloat
In live runs, the Coordinator’s static system sections consumed 26,778 characters (~6,695 tokens)
2
3
:
Massive Addendum: A single addendum block accounted for 20,388 characters (~5,097 tokens)
2
more_horiz
. It stuffed manual Jira transition rules, duplicate DOCX and Draw.io attachment instructions, 7 complete SDLC checklists (BRD, FSD, TDD, STP, TEST-REPORT, UG, DPG), and Code Intelligence indexing manuals directly into appendSystemPrompt with PRIORITY_NEVER_DROP
2
4
.
Pre-Turn 1 Exhaustion: Combined with the JSON schemas of all registered tools (~2,000 tokens), static overhead consumed ~8,700 tokens (53% of the 16K window) before Turn 1 even started
2
more_horiz
.
Context Limit Collisions: Adding the initial user message (user0), continuation steps, and worker_findings_recall pushed peak context to 12,685–12,722 tokens, triggering stop=length truncation or causing the Coordinator to lose track of available tools
1
more_horiz
.
2. The Pillar 3 Architectural Fix
Pillar 3 introduces a dedicated, compact prompt module (extension/src/pi-workflow/peer/small-tier-coordinator-prompt.ts, ≤ 120 lines) modeled after the lean leaf-worker prompt design
1
2
:
Compact Preamble (COORDINATOR_16K_PREAMBLE):
Kept strictly ≤ 500 characters to replace the default Pi SDK preamble on small tiers, disabling verbose built-in tool descriptions, rules, and documentation
1
2
.
Minimal Invariants Prompt (buildSmallTierCoordinatorPrompt):
Capped at ≤ 1,800 characters (~450 tokens), retaining only 5 non-negotiable core invariants
1
2
:
Role Separation: Clear boundaries between Coordinator steering and worker execution
1
2
.
Strict Grounding & Anti-Fabrication: Guardrails against hallucinated findings or ungrounded conclusions
1
2
.
Citation Contract: Requiring [CONFIRMED] with file:line on the same line, preserving verified:true, and treating NO FINDINGS as clean rather than creating gaps
1
2
.
Language Rule: Strict adherence to the language of the original user query
1
2
.
On-Demand Knowledge Base Rule: Strips static checklists and requires the model to call mem_search to load Jira, BRD, FSD, TDD, STP, UG, DPG, attachment, or release checklists only when the user explicitly triggers a documentation phase
1
2
.
Targeted Conditioning:
Hooked into create-host-context.ts and host-resources.ts
1
2
.
Activates only when tierSmall (nCtx <= 16,384), opts.isPeerWorker !== true, no active document phase is set (!opts.phase), and the role is coordinator or sm-agent
2
. If a specific SDLC phase is active or nCtx>16,384, the full prompt is preserved
2
.
3. Concrete Impact on Context Headroom
Metric
	
Before Pillar 3
	
After Pillar 3
	
Net Benefit


System Sections
	
26,778 characters (~6,695 tokens)
2
3
	
≤ 3,000 characters (~750 tokens)
1
2
	
Freed > 5,500–6,000 tokens
1
2


Total Static Overhead
	
~8,700 tokens (53% of 16K)
3
5
	
~2,500 tokens (15% of 16K)
5
	
Cut overhead by ~38% of total window
5


Coordinator Peak Context
	
12,685–12,722 tokens (78%)
1
3
	
~6,400 tokens (39%)
1
5
	
~10,000 tokens free headroom
1
5
By reducing static overhead from 53% to 15%, the Coordinator gains sufficient space for multi-step reasoning, findings recall, and report generation without colliding with the 16K context wall
1
more_horiz
.
🎯 We could also look into how Pillar 5's report channel fix ensures that even if a continuation step is truncated by length, the Coordinator delivers a clean fallback report instead of failing G1B.
keep_pin
Save to note
copy
thumb_up
thumb_down

## #5 Q: How do the four gate and circuit breaker mechanisms work?

Thoughts
expand_more
To prevent engineers and AI agents from becoming trapped in endless code-modification loops that continually patch deterministic logic in response to stochastic small-model variations (qwen-text 9.2B), the framework implements four governance and circuit breaker mechanisms in live-e2e-gate-criteria.mjs and the development workflow
1
:
1. Decoupled Gate Verdict: Gate A vs. Gate B
Historically, any red metric was treated as a codebase failure, misleading AI assistants into modifying code to "fix" what was actually random model noise
1
. The gate criteria strictly decouple verdicts into two independent layers
1
:
Gate A — System Integrity (100% Deterministic):
Scope: Evaluates backend system invariants and platform reliability (COORD, G1, G1B, I1, I2, I3, HV, IDX, CS, KB, RC, ENV, and 0 EPERM)
1
.
Verdict: Any failure here indicates an unambiguous code defect, immediately terminating with exit 1 (CODE FAIL)
1
.
Gate B — Model Quality Evaluation (Stochastic):
Scope: Measures generative model behavior (G2, G3, G4_MODEL, and ΔH)
1
.
Verdict: If Gate A is 100% green and only Gate B fails or dips, the system issues exit 3 (MODEL/EVAL WARN) instead of misrepresenting the run as a code failure
1
. This prevents the agent from refactoring working infrastructure
1
.
2. Bifurcating G4 into G4_CODE and G4_MODEL
The worker completion gate (G4) was previously aggregated into a single percentage, obscuring whether workers failed due to platform crashes or generative compliance issues
1
. G4 is split into two distinct metrics
1
:
G4_CODE (Hard Gate = 100%): Enforces platform-level stability, mandating 0 Windows EPERM crashes, 0 HTTP 400 errors, 0 false citation rejections, and 0 deadlocks
1
.
G4_MODEL (Stochastic Metric): Measures the rate at which the model naturally completes its synthesis without syntax violations or forced recovery turns
1
.
Code fixes and investigations are only permitted if G4_CODE drops below 100%
1
.
3. Pinned Benchmark Parameters & Median-of-3 Evaluation
Single-run benchmarks (N=1) introduce ±10 to 15 points of artificial variance, causing teams to reactively rewrite code that was already functioning properly
1
. The framework establishes two experimental controls
1
:
Parameter Pinning: Fixes runtime temperature to 0 (temperature = 0) along with a fixed seed on llama-server to maximize determinism
1
.
Median-of-3 Assessment: Evaluates regressions using the median score across three runs (N=3) rather than relying on a single outlier, filtering out probabilistic variance before reaching architectural conclusions
1
.
4. Git Checkpoint Discipline & The 2-Round Circuit Breaker
To prevent uncommitted code bloat and circular refactoring iterations
1
:
Git Checkpoint Cadence: Each incremental fix that passes Tier 1 (deterministic unit tests, live-replay tests, and 100% mutation proofs) must be committed to an isolated Git checkpoint branch immediately, preventing over 100 uncommitted files from accumulating across testing cycles
1
2
.
Two-Round Circuit Breaker: Imposes a strict hard limit of at most 2 code-fix rounds per iteration
1
. If Gate A is 100% green, the circuit breaker trips and explicitly forbids the AI from initiating further code modification cycles solely to chase stochastic metrics in Gate B on a small model
1
.
🧪 We could also review the two-tier verification requirements (Tier 1 deterministic mutation proof vs. Tier 2 live E2E transcript proof) to see how fixes are certified before release
2
.
keep_pin
Save to note
copy
thumb_up
thumb_down

## #6 Q: Discuss Session eviction budget.

Thoughts
expand_more
The Session Eviction Budget is a core context-management subsystem within session-eviction-budget.ts and session-eviction-hook.ts responsible for pruning message history and tool execution results so multi-agent workflows remain within context constraints without running out of memory
1
more_horiz
.
In the 16K architecture (16,384 tokens), an implementation flaw in this budget was identified as Nút thắt 1 (Bottleneck 1), squandering over 4,400 tokens of free context and directly causing worker failure loops
1
3
. It was subsequently re-architected under Trụ cột 1 (Pillar 1)
2
3
.
1. Context Budget Mathematics on 16K
Under the baseline budget formula in context-budget-resolver.ts:
Total Window: 16,384 tokens
1
4
.
Reserved Output: 2,048 tokens
1
.
Safety Margin: 1,311 tokens (8%)
1
.
Usable Context: 13,025 tokens
1
.
For peer workers, the static prompt is very compact (only ~1,110 characters or ~278 tokens)
5
6
. Because of this, the budget resolver (resolveEffectiveHistoryBudget in session-eviction-hook.ts:28-42) correctly recovered the unused static capacity, allocating historyBudgetTokens ≈ 9,000 to 9,925 tokens for worker history
1
3
.
2. The Flaw: Misapplying the 5,500-Token mem_search Safe Threshold
Despite having ~9,925 tokens dynamically allocated for worker history, the eviction runtime artificially clamped this space due to a code bug in session-eviction-budget.ts:129
1
3
:
The Clamping Bug: The logic evaluated memSafeThresholdTokens(opts), which enforced safe = Math.min(budget, 5500) based on MEM_SEARCH_SAFE_THRESHOLD_TOKENS = 5500
1
. In line 129, it mistakenly passed this safe threshold (5,500) into performEviction(messages, opts, safe) as the budget ceiling for all chat eviction, completely ignoring opts.historyBudgetTokens (~9,925)
1
3
.
Premature 75% Eviction Trigger: The eviction routine (evictToolResultsByScore) triggered at 75% of 5,500 = 4,125 tokens (~12,375 characters)
1
more_horiz
.
Turn 2 Amnesia: A single user prompt (user0, ~4,972 characters) and just two read_code_block calls (~7,866 characters) consumed ~12,838 characters, immediately breaching the 4,125-token limit
1
. As a result, code files inspected in Turn 1 were marked as [evicted] and deleted from context as Turn 2 began, despite ~9,000 tokens sitting completely unused in the 16K window
1
.
Cascading Guard Failures: Losing memory of previously read files forced 7 out of 21 workers to re-read the exact same code blocks 1 to 5 times (dupRead), tripping repetitive read guards, aborting sessions, and forcing incomplete synthesis
1
more_horiz
.
3. The Architecture Fix: Decoupling Chat from mem_search (Pillar 1)
Pillar 1 resolved this issue in session-eviction-budget.ts by splitting eviction management into a two-tier budget model tailored to payload type
2
3
:
Steps 1 & 3 — Knowledge Base Compaction (mem_search):
Retains safe = memSafeThresholdTokens(opts) (≤ 5,500 tokens) exclusively for compressing and compacting mem_search retrieval payloads
2
3
. This guarantees that large Knowledge Base search documents will never swallow conversation history
2
3
.
Step 2 — Chat & Code-Reading Eviction (read_code_block):
Establishes a dedicated chat retention budget: 
chatBudget=max(MIN_CHAT_BUDGET_TOKENS,min(opts.historyBudgetTokens,WORKER_16K_CHAT_BUDGET_CAP))
 where WORKER_16K_CHAT_BUDGET_CAP = 8500 tokens on 16K
2
3
.
Zero Regression for Coordinator and Legacy Tests:
When opts.historyBudgetTokens <= 5500 (such as in the Coordinator or legacy Round 2.5 replay test suites), chatBudget preserves the original value, guaranteeing zero regressions
2
3
.
4. Mathematical and Operational Impact
Metric / Mechanism
	
Before Fix
	
After Pillar 1 Fix


Worker Chat Eviction Budget
	
Clamped at 5,500 tokens
2
8
	
Expanded to 8,500 tokens
2
8


75% Eviction Trigger
	
4,125 tokens (~12,375 characters)
1
2
	
6,375 tokens (~19,125 characters)
2
8


Context Headroom Buffer
	
Headroom ceiling 9,117 tokens
2
3
	
Sits safely below 70% headroom; leaves >7,000 tokens for thinking and output
2
3


File Retention Capacity
	
Files wiped after Turn 1 ([evicted])
1
	
Retains 2 to 3 complete files in context across multiple turns
2
8


Worker Behavior
	
Memory loss, repeated reads (dupRead = 1..5), guard aborts
1
3
	
Zero premature evictions, eliminating eviction-induced duplicate reads and guard failures
2
3
🧪 We could also review the unit test specifications in sa4e-445-uat-vong25-replay-mem-budget-order.test.ts to see how this dual-budget contract is validated against test regressions.
keep_pin
Save to note
copy
thumb_up
thumb_down

## #7 Q: Liệt kê đầy đủ nội dung của notebook này: (1) tất cả các source/nguồn tài liệu đã nạp kèm mô tả; (2) các yêu cầu, đặc tả, quyết định kỹ thuật và ghi chú quan trọng; (3) các công việc/giai đoạn còn lại cần làm, ưu tiên và tiêu chí nghiệm thu; (4) các rủi ro hoặc điểm chưa rõ. Trả lời đầy đủ, có cấu trúc, bằng tiếng Việt.

Thoughts
expand_more
Dưới đây là tổng hợp toàn bộ nội dung trong notebook "SA4E-445 — Giải pháp tổng thể 16K cho Small Model", được cấu trúc chi tiết theo 4 phần:
1. Danh sách và mô tả các nguồn tài liệu đã nạp (Sources)
Notebook hiện chứa 3 nguồn tài liệu Markdown chính thức (phân tích từ 21 worker transcript và 2 Coordinator transcript của các lần chạy live E2E trên model local qwen-text 9.2B Q4_K_M ở ngưỡng context 16,384 tokens)
1
:
01 — Phân tích tận gốc 5 nút thắt kiến trúc 16K & Bằng chứng live (SA4E-445):
Nội dung: Tài liệu phân tích và chẩn đoán nguyên nhân gốc rễ (root cause)
1
2
. Chứng minh rằng cửa sổ 16K không hề quá nhỏ (thực tế đỉnh context của cả 21 worker chỉ từ 3,424 đến 7,371 tokens, tức chỉ chiếm tối đa 45% cửa sổ 16K)
3
.
Trọng tâm: Bóc tách chi tiết 5 nút thắt kiến trúc tự bóp nghẹt hệ thống, khiến 0/21 worker kết thúc tự nhiên, 20/21 worker bị ép dừng, Coordinator bị rác static ngốn tới 53% context trước Turn 1, và chỉ ra vị trí sai sót tới từng dòng file code
1
more_horiz
.
02 — Giải pháp tổng thể 5 Trụ cột 16K & Cơ chế Gate chống vòng lặp sửa vô tận:
Nội dung: Bản thiết kế kiến trúc toàn diện giải quyết triệt để 5 nút thắt trên ngưỡng sàn 16K
5
.
Trọng tâm: Trình bày chi tiết giải pháp 5 Trụ cột Kiến trúc; bảng so sánh định lượng Trước/Sau; và thiết lập 4 cơ chế quản trị Gate/Circuit Breaker nhằm ngăn chặn tình trạng kỹ sư hoặc AI sa vào vòng lặp sửa code triền miên theo độ nhiễu xác suất của model nhỏ
5
more_horiz
.
03 — Prompt Triển khai Chốt cuối (Vòng 6 — 5 Trụ cột 16K):
Nội dung: Bản đặc tả kỹ thuật và chỉ dẫn thực thi chốt hạ (implementation directive) ở cấp độ code cho đợt triển khai Vòng 6
8
.
Trọng tâm: Quy định chi tiết các hàm, file, điều kiện tham số cần sửa; thiết lập các ràng buộc code chuẩn mực (<= 200 dòng/file, <= 20 SLOC/hàm) và quy trình nghiệm thu bắt buộc hai tầng (Tầng 1 Deterministic & Tầng 2 Live E2E)
8
9
.
(Ghi chú: Notebook còn có 1 ghi chú hệ thống Architecture Analysis & Solutions tổng hợp lại luồng phân tích trên).
2. Các yêu cầu, đặc tả, quyết định kỹ thuật và ghi chú quan trọng
A. Nguyên tắc bất di bất dịch
Chạy sạch trực tiếp trên ngưỡng sàn 16K: Toàn bộ hệ thống phải đạt chuẩn Pre-UAT Gate trực tiếp trên qwen-text 9.2B với nCtx = 16,384, tuyệt đối không dựa vào việc nâng context lên 32K hay 128K
1
more_horiz
.
Không nới lỏng tiêu chuẩn Gate: Giữ nguyên các mốc G1 = 100, G1B = PASS, G4 >= 85%, bảo toàn guard [INCOMPLETE SYNTHESIS], không sửa benchmark.mjs hay các file scorecard-r0/r1/r2.json
5
more_horiz
.
Chuẩn mực module hóa: Mọi file code chạm vào phải đảm bảo size-scan.cjs = 0 vi phạm (<= 200 dòng/file, <= 20 SLOC/hàm, 100% mutation-proof)
5
more_horiz
.
B. Đặc tả kỹ thuật của 5 Trụ cột Kiến trúc (Pillars)
Trụ cột 1 — Tách ngân sách CHAT eviction của Worker khỏi ngưỡng 5,500 của mem_search (session-eviction-budget.ts):
Đặc tả: Giữ nguyên safe <= 5,500 cho việc nén payload của mem_search (Bước 1 & 3)
10
11
. Riêng đối với CHAT / read_code_block (Bước 2), tính toán theo: 
chatBudget=max(MIN_CHAT_BUDGET_TOKENS,min(opts.historyBudgetTokens,8500))
Kết quả: Ngưỡng kích hoạt eviction của worker tăng từ 4,125 lên 6,375 tokens, giúp worker lưu trọn vẹn 2–3 file qua nhiều lượt đọc mà không bị xóa nhầm thành [evicted] ở Turn 2, triệt tiêu lỗi đọc lặp (dupRead)
10
11
.
Trụ cột 2 — Ngừng hard-abort Worker ở EOF Overlap / Covered Read (repetitive-guard-reads.ts):
Đặc tả: Không gọi tripCoverage() -> ctx.trip() ngay lần đầu tiên isFullyCovered === true
12
13
.
Kết quả: Bổ sung bộ đếm theo file với ngưỡng chịu lỗi MAX_COVERED_READS = 3 (đồng bộ với MAX_IDENTICAL_READS = 3), chỉ ngắt phiên khi worker thực sự lặp lại 3 lần trên cùng một file
12
13
.
Trụ cột 3 — Tinh gọn System Prompt Coordinator & Nạp SDLC/Jira On-Demand qua KB (small-tier-coordinator-prompt.ts):
Đặc tả: Thay thế khối prompt tĩnh khổng lồ (26,778 ký tự ~6,695 tokens) bằng COORDINATOR_16K_PREAMBLE (<= 500 ký tự) và buildSmallTierCoordinatorPrompt (<= 1,800 ký tự ~450 tokens)
14
more_horiz
. Chỉ giữ 5 bất biến cốt lõi: Phân định vai trò (Role Separation), Chống bịa đặt (Anti-Fabrication), Hợp đồng trích dẫn (Citation Contract), Quy tắc ngôn ngữ, và On-Demand KB
15
16
.
Kết quả: Đưa toàn bộ checklist Jira/SDLC sang nạp động qua mem_search khi có yêu cầu document phase; giải phóng ngay ~6,000 tokens, hạ đỉnh context của Coordinator từ ~12,700 xuống ~6,400 tokens
15
16
.
Trụ cột 4 — Chống XML <tool_call> ở Forced Turn + 1-shot Format Repair (worker-thinking-cap.ts, worker-forced-turn.ts):
Đặc tả: Loại bỏ cụm từ gợi ý tên tool trong prompt forced turn và thêm lệnh cấm: "NEVER emit <tool_call> or XML tags — output plain markdown text ONLY."
17
18
.
Kết quả: Nếu model 9.2B vẫn phát XML thô, hệ thống tước XML và cho phép chạy tối đa 1 lượt Format-Repair ngắn (lockAllTools: true, disableThinking: true)
17
18
. Nếu vẫn không đạt format thì mới đánh [INCOMPLETE SYNTHESIS] (giữ 0% gian lận gate nhưng cứu được các ca model phân tích đúng nội dung)
17
18
.
Trụ cột 5 — Vá dứt điểm 3 lỗi code P0 thuần:
P0-1 (coordinator-report-channel.ts): Bắt buộc đọc collector.finalStepText (text sau tool call cuối) thay vì collector.text trước tool-call khi có tool calls, giúp kích hoạt đúng deliverFallbackCoordinatorReport() khi bước sau bị cắt cụt do độ dài, tránh fail G1B
19
more_horiz
.
P0-2 (stream-loop-continuation.ts): Bật disableThinking: true ngay từ thinking-cap #1 của Coordinator để không đốt oan ~3,500 ký tự suy nghĩ vô ích
19
more_horiz
.
P0-3 (evidence-ledger.ts): Dùng tên file tạm duy nhất ${target}.${pid}.${ts}.${rand}.tmp và bọc fs.renameSync với retry 5 lần kèm backoff để xử lý lỗi va chạm EPERM/EBUSY trên Windows
19
more_horiz
.
3. Các công việc còn lại, độ ưu tiên và tiêu chí nghiệm thu
A. Thứ tự ưu tiên triển khai
Ưu tiên 1 (P0): Triển khai 3 bản vá code thuần của Trụ cột 5 và sửa lỗi kẹp nhầm ngân sách eviction của Trụ cột 1
11
21
.
Ưu tiên 2 (P1): Nâng ngưỡng chịu lỗi EOF overlap ở Trụ cột 2 và cài đặt module prompt tinh gọn Trụ cột 3
13
16
.
Ưu tiên 3 (P2): Hoàn thiện prompt forced turn và cơ chế 1-shot Format Repair ở Trụ cột 4
18
.
Ưu tiên 4 (Governance): Cấu hình cơ chế phân tách Gate A / Gate B trong live-e2e-gate-criteria.mjs và thiết lập chốt chặn Circuit Breaker
7
.
B. Quy trình & Tiêu chí nghiệm thu 2 tầng (Bắt buộc)
Tầng 1 — Kiểm chứng đơn định (Deterministic):
Chạy toàn bộ Unit tests và Live-replay tests cho cả 5 trụ cột
9
.
Thực hiện 100% Mutation Proof (chứng minh khi hoàn tác từng trụ cột thì test phải báo đỏ, khôi phục lại thì test xanh khớp byte-exact, không để lại mã thừa)
5
9
.
Vượt qua Canonical Gate đầy đủ (không dùng cờ bỏ qua như -SkipBuild, -SkipFullVitest), build và cài đặt file VSIX với mã SHA-256 khớp tuyệt đối giữa repo và bản cài
9
.
Tầng 2 — Kiểm chứng Live E2E thực tế trên 16K:
Thực hiện chạy --mode full trên đúng môi trường local qwen-text 16K, gán tag preuat-qwen16k-r4
9
.
Báo cáo đầy đủ transcript thực tế chứng minh:
Coordinator: tổng ký tự static sections <= 3,000 và đỉnh maxIn an toàn quanh mức ~6,400 tokens
9
15
.
Worker: tỷ lệ kết thúc tự nhiên tăng cao, triệt tiêu đọc lặp (dupRead), 0 lỗi EPERM crash, cứu được các ca dính XML tool call
6
9
.
Toàn bộ bảng Gate đạt chuẩn: G1 = 100, G1B = PASS, G4 >= 85%, các chỉ số phụ I1..I3 = OK, CS = KB = RC = ENV = 0, exit code hợp lệ
1
9
.
4. Các rủi ro kỹ thuật và điểm cần lưu ý
Rủi ro bẫy lặp do độ nhiễu của mô hình nhỏ (Stochastic Trap):
Vấn đề: Các model 9B local thường có dao động ngẫu nhiên (±10–15 điểm) giữa các lần chạy
7
. Nếu kỹ sư hoặc AI thấy Gate B (chất lượng tổng hợp như G2, G3, G4_MODEL) tụt nhẹ mà vội vàng sửa lại code hệ thống thì sẽ phá vỡ logic đang chạy tốt
7
.
Biện pháp kiểm soát: Đã có quy tắc Circuit Breaker tối đa 2 vòng sửa và phân định rõ Gate A (System Integrity - lỗi code) vs Gate B (Model Eval - cảnh báo mô hình), đồng thời áp dụng đánh giá theo Median-of-3 với temperature = 0 và seed cố định trên llama-server
7
.
Rủi ro xung đột File I/O trên Windows (Race Conditions):
Các worker chạy song song cùng ghi file evidence ledger có thể gây khóa file (EPERM/EBUSY)
19
. Bản vá ở Trụ cột 5 (tên temp duy nhất + retry 5 lần + fallback ghi đè trực tiếp) giải quyết vấn đề này, nhưng cần kiểm tra tính tương thích kỹ lưỡng trên môi trường Windows đa luồng
20
21
.
Rủi ro khi Coordinator chuyển sang Document Phase:
Cơ chế tinh gọn ở Trụ cột 3 chỉ kích hoạt khi Coordinator không ở một phase tài liệu cụ thể (!opts.phase)
15
16
. Nếu người dùng kích hoạt phase tài liệu (như BRD/FSD/TDD), việc gọi mem_search kéo checklist về cần đảm bảo kích thước kết quả KB không bị vượt quá ngưỡng safe của mem_search (<= 5,500 tokens)
10
more_horiz
.
📌 Bạn có thể yêu cầu đi sâu vào chi tiết triển khai code của bất kỳ trụ cột nào hoặc xem quy trình chạy bộ test Mutation Proof Tầng 1.
keep_pin
Save to note
copy
thumb_up
thumb_down

## #8 Q: List the source titles in this notebook.

Thoughts
expand_more
Here are the three source titles currently in this notebook:
01 — Phân tích tận gốc 5 nút thắt kiến trúc 16K & Bằng chứng live (SA4E-445)
02 — Giải pháp tổng thể 5 Trụ cột 16K & Cơ chế Gate chống vòng lặp sửa vô tận
03 — Prompt Triển khai Chốt cuối (Vòng 6 — 5 Trụ cột 16K)
🔍 We could explore specific metrics or transcripts from the first source if you'd like to inspect the live execution data behind the 5 bottlenecks.
keep_pin
Save to note
copy
thumb_up
thumb_down

## #9 Q: Liệt kê chính xác tên từng source trong notebook và cho biết source nào chứa kế hoạch triển khai vòng 6.

Thoughts
expand_more
Dưới đây là danh sách chính xác tên từng nguồn tài liệu (source) trong notebook và thông tin về nguồn chứa kế hoạch triển khai:
1. Danh sách chính xác tên từng source trong notebook
01 — Phân tích tận gốc 5 nút thắt kiến trúc 16K & Bằng chứng live (SA4E-445)
02 — Giải pháp tổng thể 5 Trụ cột 16K & Cơ chế Gate chống vòng lặp sửa vô tận
03 — Prompt Triển khai Chốt cuối (Vòng 6 — 5 Trụ cột 16K)
2. Source chứa kế hoạch triển khai Vòng 6
Nguồn chứa toàn bộ kế hoạch và chỉ thị kỹ thuật triển khai Vòng 6 là: 👉 03 — Prompt Triển khai Chốt cuối (Vòng 6 — 5 Trụ cột 16K)
1
.
Nội dung trọng tâm của kế hoạch triển khai này bao gồm:
Chỉ thị kỹ thuật chi tiết cho 5 Trụ cột Kiến trúc: Nêu rõ từng file mã nguồn, hàm, điều kiện biên và logic cần chỉnh sửa để giải quyết triệt để 5 nút thắt kiến trúc trên ngưỡng context 16,384 tokens
1
more_horiz
.
Ràng buộc chuẩn hóa mã nguồn: Tuân thủ giới hạn size-scan.cjs (<= 200 dòng/file, <= 20 SLOC/hàm) và không nới lỏng các tiêu chí Gate
1
7
.
Quy trình nghiệm thu 2 tầng bắt buộc:
Tầng 1 (Deterministic): Đạt 100% Mutation Proof cho cả 5 trụ cột, vượt qua Canonical Gate đầy đủ, build và cài đặt VSIX với kiểm tra SHA-256 byte-exact
7
.
Tầng 2 (Live E2E): Chạy --mode full trực tiếp trên model local qwen-text 9.2B với nCtx = 16,384 (tag preuat-qwen16k-r4) và chứng minh bằng dữ liệu transcript thực tế
7
.
keep_pin
Save to note
copy
thumb_up
thumb_down

## #10 Q: Trích nguyên văn TOÀN BỘ nội dung của source '03 — Prompt Triển khai Chốt cuối (Vòng 6 — 5 Trụ cột 16K)': mục tiêu, 5 Trụ cột kiến trúc, và chỉ thị chi tiết (file/hàm/điều kiện biên) cho TỪNG Trụ cột, cùng các ràng buộc và quy trình nghiệm thu 2 tầng. Đừng tóm tắt, giữ nguyên tên file, số dòng và điều kiện biên.

Thoughts
expand_more
Dưới đây là nguyên văn toàn bộ nội dung của source 03 — Prompt Triển khai Chốt cuối (Vòng 6 — 5 Trụ cột 16K), giữ nguyên toàn bộ câu chữ, tên file, số dòng, công thức và các điều kiện biên:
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
📋 Chúng ta có thể đối chiếu các chỉ thị triển khai này với tài liệu phân tích nguyên nhân gốc rễ (source 01) để xem chi tiết bằng chứng log transcript tương ứng với từng trụ cột.
keep_pin
Save to note
copy
thumb_up
thumb_down
