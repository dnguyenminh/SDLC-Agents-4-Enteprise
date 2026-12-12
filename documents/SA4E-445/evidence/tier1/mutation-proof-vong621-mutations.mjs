// SA4E-445 — VÒNG 6.2.1 — 20 MUTATION cho 5 nhóm lỗi thật (HM1..HM5).
//
// MỖI mutation: [label | the production file | the [from, to] pairs | the suites
// that must go RED]. 20 mutation ⇒ proof `mutation-proof-preuat-vong621.log`.
//
// ANCHOR EOL-AWARE: các file peer của repo dùng LF ⇒ anchor nhiều dòng khớp
// BYTE-EXACT (không có bước này ⇒ anchor "0 lần" ⇒ SKIP, KHÔNG tính PROVEN).
//
// NHÓM:
//   HM1 — 6 mutation (false positives của nhãn scope): so sánh case, basename,
//          negation, union ledger của worker, allow-list extension, citation
//          dạng đường dẫn tuyệt đối;
//   HM2 — 6 mutation (rolling fold): mẫu số ratio guard, early stop, effective
//          chunk, ranh giới câu, header trùng, cap danh sách file;
//   HM3 — 3 mutation (sanitizer): nhãn unknown-KB, write guard, lookbehind Windows;
//   HM4 — 4 mutation (metrics + contention): nguồn digest, FIFO queue, timeout,
//          merge của artifact;
//   HM5 — 1 mutation (citation regex): đường dẫn KHÔNG giới hạn độ dài ⇒
//          backtracking O(n²) quét 40.000 ký tự (1,67 s/lần).

/** The test path of a suite (relative to extension/). */
const t = (name) => `src/pi-workflow/__tests__/${name}`;
/** The regression suites of vòng 6.2.1. */
export const T_HM1 = [t('sa4e-445-uat-round621-hm1-system-checks.test.ts')];
export const T_HM2 = [t('sa4e-445-uat-round621-hm2-rolling-fold.test.ts')];
export const T_HM3 = [t('sa4e-445-uat-round621-hm3-sanitizer.test.ts')];
export const T_HM4 = [t('sa4e-445-uat-round621-hm4-compaction.test.ts')];
export const T_HM5 = [t('sa4e-445-uat-round621-hm5-citation-backtracking.test.ts')];

/** The production files of vòng 6.2.1. */
const PATHS = 'extension/src/pi-workflow/peer/report-system-check-paths.ts';
const SANITIZE = 'extension/src/pi-workflow/peer/report-sanitize-system-checks.ts';
const FOLD = 'extension/src/pi-workflow/peer/worker-compaction-rolling-fold.ts';
const STOP = 'extension/src/pi-workflow/peer/worker-compaction-fold-stop.ts';
const BUDGET = 'extension/src/pi-workflow/peer/worker-compaction-fold-budget.ts';
const TEXT = 'extension/src/pi-workflow/peer/worker-compaction-fold-text.ts';
const KB_IDS = 'extension/src/pi-workflow/peer/report-unknown-kb-ids.ts';
const GUARD = 'extension/src/pi-workflow/session-host/report-write-guard.ts';
const BARE = 'extension/src/pi-workflow/peer/report-missing-bare-files.ts';
const DIGEST = 'extension/src/pi-workflow/peer/worker-compaction-digest.ts';
const METRICS = 'extension/src/pi-workflow/peer/worker-compaction-metrics.ts';
const LLM = 'extension/src/pi-workflow/peer/worker-compaction-llm.ts';

/** The 18 mutations of vòng 6.2.1. */
export const MUTATIONS_VONG621 = [
  ['HM1-a the path comparison is CASE-SENSITIVE again (a read file is labelled)',
    PATHS,
    [[`  return (file ?? '').replace(/\\\\/g, '/').replace(/^\\.\\//, '').toLowerCase();`,
      `  return (file ?? '').replace(/\\\\/g, '/').replace(/^\\.\\//, '');`]], T_HM1],
  ['HM1-b the BASENAME match is gone (a read file is labelled by its bare name)',
    PATHS,
    [[`  if (!key.includes('/')) return basenames.has(basenameOf(key));`,
      `  if (!key.includes('/')) return false;`]], T_HM1],
  ['HM1-c the NEGATION skip is gone (a denial is labelled as a read)',
    SANITIZE,
    [[`  return DENIAL_RE.test(line) || NEGATION_RE.test(line);`,
      `  return DENIAL_RE.test(line);`]], T_HM1],
  ['HM1-d the coordinator does NOT merge the ledgers of its WORKERS',
    PATHS,
    [[`  const raw = [...ledgerPaths(sessionId, workspaceRoot)];
  for (const tabId of workerTabIds(sessionId, workspaceRoot)) {
    raw.push(...ledgerPaths(tabId, workspaceRoot));
  }`,
      `  const raw = [...ledgerPaths(sessionId, workspaceRoot)];`]], T_HM1],
  ['HM1-e the EXTENSION allow-list is gone (the prose is read as a file)',
    PATHS,
    [[`  if (!FILE_EXTENSIONS.has(extensionOf(key))) return false;`,
      `  // mutated: the extension allow-list is gone`]], T_HM1],
  ['HM1-f the ABSOLUTE citation of a read file is not verified (the suffix match is gone)',
    PATHS,
    [[`  if (!key.startsWith('/')) return false;
  for (const p of paths) {
    if (p && key.endsWith(\`/\${p}\`)) return true;
  }
  return false;`,
      `  return false;`]], T_HM1],
  ['HM2-a the ratio guard compares the reply with the CHUNK alone again',
    FOLD,
    [[`  const inputTokens = estimateTokens(state.summary) + estimateTokens(chunk);`,
      `  const inputTokens = estimateTokens(chunk);`]], T_HM2],
  ['HM2-b the EARLY STOP is gone (the fold pays one extra pass for a short tail)',
    FOLD,
    [[`    if (fitsInOnePass(state)) break;`, ``]], T_HM2],
  ['HM2-c the effective chunk IGNORES the running summary (the prompt overflows)',
    STOP,
    [[`  return Math.max(1024, state.chunkCharLimit - state.summary.length);`,
      `  return state.chunkCharLimit;`]], T_HM2],
  ['HM2-d the bare "." is a sentence boundary again (a citation is cut in half)',
    BUDGET,
    [[`  for (const mark of ['\\n\\n', '\\n', '. ', '! ', '? ']) {`,
      `  for (const mark of ['\\n\\n', '\\n', '. ', '! ', '? ', '.', '!', '?']) {`]], T_HM2],
  ['HM2-e the open-questions HEADER is not skipped (the second pass duplicates it)',
    TEXT,
    [[`    if (!text || text === COMPACT_OPEN_QUESTIONS_HEADER) continue;`,
      `    if (!text) continue;`]], T_HM2],
  ['HM2-f the file list of the fold prompt is NOT capped (it eats the budget)',
    TEXT,
    [[`  const list = files.length ? files.slice(0, 12).join(', ') : '(none)';`,
      `  const list = files.length ? files.join(', ') : '(none)';`]], T_HM2],
  ['HM3-a the unknown-KB label uses the SHARED idempotency regex again',
    KB_IDS,
    [[`  DENIAL_RE, blockEnd, blockStart, downgradeAncestors, downgradeBlock,`,
      `  ALREADY_NOTED_RE, DENIAL_RE, blockEnd, blockStart, downgradeAncestors, downgradeBlock,`],
      [`    if (!out[i]!.trim() || UNKNOWN_KB_NOTED_RE.test(out[i]!)) continue;`,
        `    if (!out[i]!.trim() || ALREADY_NOTED_RE.test(out[i]!)) continue;`]], T_HM3],
  ['HM3-b the write guard writes the RAW content again (no sanitizer on disk)',
    GUARD,
    [[`      if (guard.downgraded === 0 && guard.content === content) return original(toolCallId, params, ...rest);`,
      `      if (guard.downgraded === 0) return original(toolCallId, params, ...rest);`]], T_HM3],
  ['HM3-c the lookbehind does NOT know the "\\" of a WINDOWS path again',
    BARE,
    [[`  /(?<![/\\w.\\\\-])[A-Za-z][A-Za-z0-9_.-]*\\.(?:tsx|jsx|mjs|cjs|ts|js|py|go|java|cs|svelte|vue):\\d+/g;`,
      `  /(?<![/\\w.-])[A-Za-z][A-Za-z0-9_.-]*\\.(?:tsx|jsx|mjs|cjs|ts|js|py|go|java|cs|svelte|vue):\\d+/g;`]], T_HM3],
  ['HM4-a the SOURCE of the digest is not counted (the blind spot is back)',
    DIGEST,
    [[`  state.digestLlmSucceeded = (state.digestLlmSucceeded ?? 0) + (digest.source === 'llm' ? 1 : 0);
  state.digestFallbackCount = (state.digestFallbackCount ?? 0) + (digest.source === 'llm' ? 0 : 1);`,
      `  void digest;`]], T_HM4],
  ['HM4-b the FIFO queue is gone (the compactions run at the same time again)',
    DIGEST,
    [[`    return await enqueueCompaction(() => buildCompactionDigest(
      counted, input, (p, f) => { counters.passes = p; counters.failed = f ? 1 : 0; },
    ));`,
      `    return await buildCompactionDigest(
      counted, input, (p, f) => { counters.passes = p; counters.failed = f ? 1 : 0; },
    );`]], T_HM4],
  ['HM4-c the timeout of the digest is back to 20.000 ms (the queue kills it)',
    LLM,
    [[`export const DIGEST_TIMEOUT_MS = 60_000;`, `export const DIGEST_TIMEOUT_MS = 20_000;`]], T_HM4],
  ['HM4-d the artifact does NOT merge the digest counters (the totals are lost)',
    METRICS,
    [[`    digestLlmSucceeded: base.digestLlmSucceeded + (incoming.digestLlmSucceeded ?? 0),
    digestFallbackCount: base.digestFallbackCount + (incoming.digestFallbackCount ?? 0),`,
      `    digestLlmSucceeded: base.digestLlmSucceeded,
    digestFallbackCount: base.digestFallbackCount,`]], T_HM4],
  ['HM5-a the citation regex is UNBOUNDED again (the O(n²) backtracking is back)',
    TEXT,
    [[`const CITATION_RE = /([\\w.@/\\\\-]{1,260}\\.[A-Za-z][\\w]*|Dockerfile|Makefile|LICENSE|README|CODEOWNERS):(\\d+)/g;`,
      `const CITATION_RE = /([\\w.@/\\\\-]+\\.[A-Za-z][\\w]*|Dockerfile|Makefile|LICENSE|README|CODEOWNERS):(\\d+)/g;`]], T_HM5],
];
