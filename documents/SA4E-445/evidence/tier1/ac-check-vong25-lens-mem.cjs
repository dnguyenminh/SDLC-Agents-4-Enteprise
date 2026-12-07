// SA4E-445 Vòng 2.5 — AC-check PHẦN SOURCE (M4 Coordinator/QA + M5 mem_search).
// Tách riêng để giữ mỗi file ≤ 200 dòng (cùng pattern với vitest AC-check đã tách 3 file).
const path = require('node:path');

const EXT = path.resolve(__dirname, '..', '..', '..', '..', 'extension', 'src', 'pi-workflow');

// ────────────────────────────────────── M4 — Coordinator / QA polish
function checkM4Coordinator(has) {
  const lang = path.join(EXT, 'peer', 'coordinator-language.ts');
  const summary = path.join(EXT, 'peer', 'delegation-summary.ts');
  const asyncRep = path.join(EXT, 'peer', 'spawn-async-report.ts');
  const block = path.join(EXT, 'peer', 'verified-findings-block.ts');
  has(lang, 'export function noteCoordinatorLanguage', 'M4.1 the language flag is exported');
  has(lang, 'export function coordinatorLanguageLine', 'M4.2 the language line is exported');
  has(lang, '[REPORT LANGUAGE]', 'M4.3 the language line has a pinned marker');
  has(summary, 'languageLine', 'M4.4 the blocking summary takes the language line');
  has(asyncRep, 'coordinatorLanguageLine(callerTabId)', 'M4.5 the async summary takes the language line');
  has(block, 'CLAIM_LINE_RE', 'M4.6 firstCitation prefers the claim line');
  has(block, 'SECONDARY_RE', 'M4.7 firstCitation rejects the secondary citations');
  has(block, 'ANNOTATED_RE', 'M4.8 firstCitation skips the host-annotated lines');
}

function checkM4Qa(has, lacks) {
  const specs = path.join(EXT, 'peer', 'delegation-specs.ts');
  const directive = path.join(EXT, 'peer', 'findings-directive.ts');
  const fallback = path.join(EXT, 'session-host', 'fallback-coordinator-sections.ts');
  // The QA runtime-check contract lives in the qa-agent ROLE LENS (a separate
  // 449-char block broke the PINNED 16K leaf budget — blueprint PHẦN 6 / Z1).
  const lens = path.join(EXT, 'peer', 'role-guidance-data.ts');
  const guidance = path.join(EXT, 'peer', 'role-guidance.ts');
  has(specs, 'buildRoleGuidanceBlock(role', 'M4.9 the worker task carries the role lens');
  has(lens, 'GUARD paths', 'M4.10 the qa lens carries the GUARD-path rule');
  has(lens, 'report FINDINGS: 0', 'M4.11 the qa lens carries the provability bar');
  has(fallback, 'isVietnameseTask', 'M4.12 the public path of isVietnameseTask is unchanged');
  has(lens, 'Task is the ACTION', 'M4.13 the qa lens keeps the Screenplay rule (pinned)');
  lacks(specs, 'WORKER_QA_RUNTIME_CHECK_CONTRACT', 'M4.14 the brief carries NO separate QA block');
  lacks(directive, 'export const WORKER_QA_RUNTIME_CHECK_CONTRACT', 'M4.15 the dead QA constant is gone');
  // The footer must NOT repeat the report format (the same prompt).
  lacks(guidance, 'mark the rest "unverified"', 'M4.16 the role lens does not repeat the report format');
}

function checkM4DirectiveBound(read, check) {
  // The directive is PINNED (≤ 1.200 chars rendered — asserted by the RUNTIME
  // AC-check); here the SOURCE block is bounded (the literal + its framing).
  const directive = path.join(EXT, 'peer', 'findings-directive.ts');
  const directiveSrc = read(directive);
  const directiveBlock = /export const WORKER_FINDINGS_VERIFY_DIRECTIVE =([\s\S]*?);\r?\n/.exec(directiveSrc);
  check('M4.17 the verify directive source block stays bounded', !!directiveBlock && directiveBlock[1].length <= 1400, directiveBlock ? directiveBlock[1].length : 'not found');
}

// ─────────────────────────────────────────── M5 — mem_search compaction
// (vá 4: the threshold + the estimator moved to `mem-search-budget.ts`; the
//  budget steps moved to `session-eviction-budget.ts`.)
function checkM5(has, lacks) {
  const compaction = path.join(EXT, 'session-host', 'mem-search-compaction.ts');
  const budgetFile = path.join(EXT, 'session-host', 'mem-search-budget.ts');
  const offload = path.join(EXT, 'session-host', 'mem-search-offload.ts');
  const budget = path.join(EXT, 'transcript-compaction', 'mem-budget-compactor.ts');
  const feedback = path.join(EXT, 'session-host', 'tool-feedback-extension.ts');
  const eviction = path.join(EXT, 'session-host', 'session-eviction-apply.ts');
  const steps = path.join(EXT, 'session-host', 'session-eviction-budget.ts');
  const observer = path.join(EXT, 'session-host', 'repetitive-guard-observers.ts');
  has(budgetFile, 'export const MEM_SEARCH_COMPACT_MIN_CHARS = 4000', 'M5.1 the compaction threshold is 4.000 chars');
  has(compaction, 'export const MEM_SEARCH_SAFE_THRESHOLD_TOKENS = 5500', 'M5.2 the safe threshold is 5.500 tokens');
  has(compaction, 'export function compactMemSearchText', 'M5.3 the compaction is exported');
  has(budgetFile, 'export function estimateContextTokensOfResult', 'M5.4 the estimator is exported');
  has(compaction, 'export function memOffloadNote', 'M5.5 the offload note has ONE source of truth');
  has(offload, 'memOffloadNote(raw.length, entryId)', 'M5.6 the offload uses the shared note');
  has(offload, 'mirrorToBackendKb: false', 'M5.7 the offload never mirrors to the backend KB');
  has(budget, 'export function compactMemResultsToBudget', 'M5.8 the budget pass is exported');
  has(feedback, 'memSearchPatch(e, this.sessionId, this.workspaceRoot', 'M5.9 the tool-feedback patches the mem_search result');
  has(feedback, "e.toolName === 'grep' && !e.input.path", 'M5.10 a grep without a path defaults to the scope');
  has(eviction, 'export function memSafeThresholdTokens', 'M5.11 the safe threshold resolver is exported');
  has(steps, 'compactMemResultsToBudget(messages, safe, budgetOpts)', 'M5.12 the budget pass runs inside the eviction');
  has(observer, 'estimateContextTokensOfResult(toolName, result)', 'M5.13 the guard counts the compacted size');
  lacks(observer, 'ctx.state.liveContextTokens = ctx.state.usedTokens', 'M5.14 the guard never freezes the live gauge');
}

// ─────────────────────────────── M6 — vá 4: the TWO-TIER mem budget contract
function checkM6(has, read, check) {
  const budgetFile = path.join(EXT, 'session-host', 'mem-search-budget.ts');
  const offload = path.join(EXT, 'session-host', 'mem-search-offload.ts');
  const steps = path.join(EXT, 'session-host', 'session-eviction-budget.ts');
  const eviction = path.join(EXT, 'session-host', 'session-eviction-apply.ts');
  const host = path.join(EXT, 'session-host', 'host-loader-extensions.ts');
  has(budgetFile, 'export function memNeedsCompaction', 'M6.1 the dynamic compaction decision is exported');
  has(budgetFile, 'currentChatTokens', 'M6.2 the decision reads the CURRENT chat tokens');
  has(budgetFile, 'safeThresholdTokens', 'M6.3 the decision reads the safe threshold');
  has(budgetFile, 'export function memCompactMaxChars', 'M6.4 the compaction cap is dynamic');
  has(offload, 'export function memSearchPatch', 'M6.5 the mem patch is exported');
  has(steps, 'export function applyBudgetSteps', 'M6.6 the 3-step budget is exported');
  has(eviction, 'applyBudgetSteps(working, opts, memSafeThresholdTokens(opts))', 'M6.7 the eviction runs the 3-step budget');
  has(host, 'memSafeThresholdTokens(evictionOpts)', 'M6.8 the host wires the safe threshold into the feedback extension');
  // The ORDER of the 3 steps is the CONTRACT of vá 4 (mem → chat → tombstone).
  // The markers are the CALL signatures (an import statement would be a false
  // match — the order must be read from the body of `applyBudgetSteps`).
  const src = read(steps);
  const iMem = src.indexOf('compactMemResultsToShape(working, safe, budgetOpts)');
  const iChat = src.indexOf('performEviction(messages, opts,');
  const iTomb = src.indexOf('compactMemResultsToBudget(messages, safe, budgetOpts)');
  check('M6.9 the mem compaction runs BEFORE the chat eviction', iMem >= 0 && iChat >= 0 && iMem < iChat, `mem=${iMem} chat=${iChat}`);
  check('M6.10 the tombstone runs AFTER the chat eviction', iTomb >= 0 && iTomb > iChat, `tomb=${iTomb} chat=${iChat}`);
}

module.exports = { checkM4Coordinator, checkM4Qa, checkM4DirectiveBound, checkM5, checkM6 };
