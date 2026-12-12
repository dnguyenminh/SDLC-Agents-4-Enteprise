// SA4E-445 — VÒNG 6.2 (TA fix) — 8 MUTATION MỚI cho các finding của TA.
//
// MỖI mutation: [label | the production file | the [from, to] pairs | the suites
// that must go RED]. 8 mutation (F1, F2, F3, F4, F5, F6, F7, F9) ⇒ tổng cộng
// 15 mutation cũ + 8 mutation mới = 23 mutation trong proof `…-ta-fix.log`.
// (Dùng chung với `mutation-proof-vong62-mutations.mjs` — KHÔNG nhân bản.)
//
// ANCHOR EOL-AWARE: một anchor nhiều dòng phải khớp BYTE-EXACT ⇒ nó dùng
// line ending của file đích (repo có file CRLF VÀ file LF — `openai-provider.ts`
// là CRLF, các file peer là LF). Không có bước này ⇒ anchor "0 lần" ⇒ SKIP.
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The repo root (the paths of the mutations are repo-relative). */
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

/** The test path of a suite (relative to extension/). */
const t = (name) => `src/pi-workflow/__tests__/${name}`;
/** The regression suites of the TA fixes (the fold caps / the grounding / the provider). */
export const T_TA_FOLD = [t('sa4e-445-uat-round62-ta-fold-caps.test.ts')];
export const T_TA_GROUNDING = [t('sa4e-445-uat-round62-ta-grounding.test.ts')];
export const T_TA_PROVIDER = ['src/mcp/providers/__tests__/openai-provider.local-host.test.ts'];
export const T_TA_TRIP = [t('sa4e-445-uat-round62-hm1-compaction-before-forced-turn.test.ts')];
export const T_TA_METRICS = [t('sa4e-445-uat-round62-compaction-metrics.test.ts')];

/** The production file of the provider (the CRLF one — the anchors must fit). */
const PROVIDER = 'extension/src/mcp/providers/openai-provider.ts';

/** The line ending of a file (CRLF or LF). */
function eolOf(file) {
  return readFileSync(join(REPO, file), 'utf8').includes('\r\n') ? '\r\n' : '\n';
}

/** The pairs of ONE mutation — the line endings of the file are applied. */
function pairsOf(file, from, to) {
  const eol = eolOf(file);
  const fit = (text) => text.replace(/\r\n/g, '\n').replace(/\n/g, eol);
  return [[fit(from), fit(to)]];
}

/** The 8 mutations of the TA fixes (F1 + F2 + F3 + F4 + F5 + F6 + F7 + F9). */
export const MUTATIONS_TA_FIX = [
  ['F1-a the fold DROPS the summary (the compressed old history is lost again)',
    'extension/src/pi-workflow/peer/worker-compaction-fold-assemble.ts',
    [[`  return \`\${summary}\\n\\n\${pending.slice(-room)}\`;`,
      `  return pending.slice(-cap);`]], T_TA_FOLD],
  ['F2-a the fast path is measured in CHARS again (the token budget is ignored)',
    'extension/src/pi-workflow/peer/worker-compaction-rolling-fold.ts',
    [[`  if (fitsFastPath(text, input.nCtx)) return { text, passes: 0, failed: false };`,
      `  if (text.length <= 12_000) return { text, passes: 0, failed: false };`]], T_TA_FOLD],
  ['F3-a the LOCAL predicate is "not the default base URL" again (the clouds get the field)',
    PROVIDER,
    pairsOf(PROVIDER, `    // one decides the context window and must not change).
    applyDisableThinking(body, options?.disableThinking, isLocalLlmBase(this.apiBase));
    return body;`, `    applyDisableThinking(body, options?.disableThinking, this.isLocalServer());
    return body;`), T_TA_PROVIDER],
  ['F4-a the retry covers EVERY 4xx again (a 401 / a 429 is retried for nothing)',
    'extension/src/mcp/providers/openai-helpers.ts',
    [[`  if (!RETRYABLE_STATUSES.has(response.status) || !body.chat_template_kwargs) return response;`,
      `  if (!(response.status >= 400 && response.status < 500) || !body.chat_template_kwargs) return response;`]], T_TA_PROVIDER],
  ['F5-a the tools path IGNORES the reasoning-off flag again',
    PROVIDER,
    pairsOf(PROVIDER, `    if (options?.temperature !== undefined) { body.temperature = options.temperature; }
    applyDisableThinking(body, options?.disableThinking, isLocalLlmBase(this.apiBase));
    return body;`, `    if (options?.temperature !== undefined) { body.temperature = options.temperature; }
    return body;`), T_TA_PROVIDER],
  ['F6-a the trip predicate is DUPLICATED again (a cut turn without thinking is a trip)',
    'extension/src/pi-workflow/peer/worker-compaction-trip.ts',
    pairsOf('extension/src/pi-workflow/peer/worker-compaction-trip.ts', `  return isCompactionTripFor(state.result, state.lastThinking);`,
      `  const stop = state.result.stopReason;
  if (stop !== 'aborted' && stop !== 'length') return isHeadroomTrip(state.result);
  return true;`), T_TA_TRIP],
  ['F7-a the SUFFIX match is GONE (an absolute citation of a read file is demoted)',
    'extension/src/pi-workflow/peer/worker-compaction-fold-text.ts',
    [[`    if (!isAllowed(normalizePath(match[1] ?? ''), allow)) return true;`,
      `    if (!allow.has(normalizePath(match[1] ?? ''))) return true;`]], T_TA_GROUNDING],
  ['F9-a the FAILED folds are NOT counted (the heuristic trips are invisible)',
    'extension/src/pi-workflow/peer/worker-compaction-digest.ts',
    [[`  state.compactionFoldFailed = (state.compactionFoldFailed ?? 0) + failed;`,
      `  void failed;`]], T_TA_METRICS],
];
