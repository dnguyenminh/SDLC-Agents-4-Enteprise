/**
 * SA4E-445 — coordinator directive for worker findings.
 *
 * UAT lesson (export 212139): a small-tier coordinator that receives worker
 * findings and then VERIFIES THEM ITSELF burns its own 16K context (85 tool
 * calls) and ships a hallucinated report. Verification is DELEGATED — fresh
 * verifier workers re-read the cited file:line (see delegation-rounds.ts).
 *
 * The directive keeps the "do not redo everything" budget protection and tells
 * the coordinator what its REAL job is: trust the verified rounds, report gaps
 * honestly, synthesize — and only spawn ONE narrowly-scoped follow-up worker
 * if a critical gap remains.
 */
/**
 * SA4E-445 AA5 — the coordinator directive for worker findings (COMPACT).
 *
 * LIVE EVIDENCE (session `67fda168`): the directive was ~2.900 chars — it
 * crossed the 1.024-token auto-chunk threshold on its own, so the prompt was
 * split and the coordinator lost the Round-1 / Round-2 distinction.
 *
 * The six core rules are kept VERBATIM in meaning (and every phrase the
 * existing suites pin is kept); only the prose is cut.
 *
 * PINNED PHRASES (do NOT drop — the existing suites assert them):
 *   "do NOT explore or read files yourself" (auto-delegate + peer-parallel),
 *   "ls / find / read / grep / code_search", "REFUTE and DROP", "MISSING file",
 *   "NO RELEVANT FINDINGS", "UNVERIFIED / GAP", "[SYSTEM-CHECK VERIFIED]",
 *   "ROUND CONFLICT", "CONFLICT for human investigation", "superseded",
 *   "NOT RECALLED", "Entry begins:", "FAILED", "peer_spawn_parallel",
 *   "ORIGINAL USER REQUEST", "SCOPE OF A "NO RELEVANT FINDINGS" ANSWER",
 *   "INSUFFICIENT VERIFIED DATA", "[HOST-VERIFIED STRUCTURED FINDINGS]",
 *   "[tab:xxxxxxxx, finished]", "FULL relative paths", "SESSION DATE".
 *
 * SA4E-445 PHẦN 16 (`II3`/`II4`) — rule (8) is the SCOPE TABLE contract:
 * the per-scope table is COPIED from the ROUND lines, never re-derived from
 * the worker prose, and an `UNVERIFIED` scope is never a gap candidate.
 * The prose was cut elsewhere to pay for it — the budget is NOT relaxed.
 */
export const WORKER_FINDINGS_VERIFY_DIRECTIVE =
  'YOU COORDINATE (small context): do NOT explore or read files yourself (ls / find / read / grep / code_search locked). ' +
  '(0) Prefer [HOST-VERIFIED STRUCTURED FINDINGS], else worker_findings_recall (1 q/call). ' +
  '(1) [CONFIRMED] ONLY with [HOST-VERIFIED] or [SYSTEM-CHECK VERIFIED]; a "not found" row = MISSING file = FALSE — REFUTE and DROP it. ' +
  '(2) No peer_send into a [tab:xxxxxxxx, finished] tab. ' +
  '(3) No verified finding → INSUFFICIENT VERIFIED DATA + UNVERIFIED / GAP; FAILED/GAP = gaps — list honestly; NEVER invent paths/lines/IDs/dates. ' +
  '(4) SCOPE OF A "NO RELEVANT FINDINGS" ANSWER: your question; never recalled = "NOT RECALLED" (recall: "Entry begins: …"). ' +
  '(5) Cite FULL relative paths, never a bare name; ROUND CONFLICT (no shared file) = CONFLICT for human investigation, never "superseded". ' +
  '(6) Use the SESSION DATE from the header, NEVER invent one. ' +
  '(7) Write the FINAL report in the EXACT language of the ORIGINAL USER REQUEST (Vietnamese if it is); tag findings [CONFIRMED]/[REFUTED]/[CORRECTED] + #id, list gaps; critical gap? spawn ONE narrow worker via peer_spawn_parallel. ' +
  '(8) SCOPE TABLE: COPY the ROUND scope lines; NEVER re-describe a finding; UNVERIFIED ≠ gap candidate.';

/**
 * SA4E-445 PHẦN 16 (`II3`/`II4`) — the SCOPE TABLE contract.
 *
 * LIVE EVIDENCE (UAT 2026-12-01, coordinator `ae31f9bc`): the final report
 * table described 3 of 8 scopes WRONG — it called a verifier that had run a
 * "dead verifier", it called a scope with `FINDINGS: 1` a "0 defects" scope,
 * and it listed a finding the worker itself had already refuted. The
 * coordinator RE-READ the worker prose to build that table — and the prose is
 * exactly what a 16K model paraphrases badly.
 *
 * The table is therefore COPIED from the machine-readable facts of the
 * findings index (`scope | declared | STATUS | verified`), never re-derived.
 *
 * WHY A SEPARATE CONSTANT: `WORKER_FINDINGS_VERIFY_DIRECTIVE` is pinned at
 * ≤1.200 chars (AA5 — it must never cross the auto-chunk threshold on its
 * own). The table contract is a DIFFERENT concern, rendered next to the data
 * it describes; the directive budget is NOT relaxed.
 *
 * SA4E-445 PHẦN 17 (P1-4): the contract was 417 chars and REPEATED rule (8)
 * of the directive ("COPY … NEVER re-describe … UNVERIFIED ≠ gap candidate") —
 * the same instruction twice in the same prompt, ~100 wasted tokens of a 16K
 * coordinator. It now ONLY decodes the STATUS values (the directive already
 * carries the rule) — one instruction, one place.
 *
 * SA4E-445 Vòng 2 (P0, mục 4a): the contract ends with the pointer to the
 * `[VERIFIED FINDINGS]` block — the entries of that block are MANDATORY in the
 * final report (UAT `6b8fcb54`: the coordinator dropped the verified entry
 * `#653237` and reported `userMetScopes = 0/4`). The 300-char pin is NOT
 * relaxed: the three rules of that block live in the SEPARATE citation
 * contract below (rendered right next to this one).
 */
export const WORKER_SCOPE_TABLE_CONTRACT =
  '[SCOPE TABLE] one row per scope — scope | declared | STATUS | verified — copy verbatim. '
  + 'VERIFIED = a verify round ran (recall its verdict) · UNVERIFIED = findings exist, unchecked · '
  + 'GAP = no finding · NO FINDINGS = reviewed, nothing found · [VERIFIED FINDINGS] = 100% mandatory.';

/**
 * SA4E-445 Vòng 2 (P0) — the CITATION contract of the coordinator's report.
 *
 * LIVE EVIDENCE (UAT `6b8fcb54` r1 — scorecard `I2` VIOLATED): the coordinator
 * wrote the verdict on ONE line (`**[#653113] [CONFIRMED] …**`) and the
 * citation on the NEXT one (`- **File:** e2e/src/…/SendChatMessage.ts (dòng
 * ~26)`) ⇒ the `[CONFIRMED]` line carried NO `file:line` ⇒ the report leaked
 * an ungrounded claim. The same round dropped a `verified:true` entry of
 * `worker-findings-index.json` (`G3` = 0/4 scopes met — the entry `d51f19f9`,
 * scope `semantic`, `analyzer-declare.ts:24-27`) and attributed the content
 * of `analyzer-flow.ts:89` to the KB id `#653153` — a KB-ID mismatch.
 *
 * WHY A SEPARATE CONSTANT: `WORKER_FINDINGS_VERIFY_DIRECTIVE` is pinned at
 * ≤1.200 chars (AA5) and every pinned phrase must stay verbatim — this is a
 * DIFFERENT concern, rendered next to the data it describes (exactly like
 * `WORKER_SCOPE_TABLE_CONTRACT`). The directive budget is NOT relaxed.
 *
 * THE THREE RULES OF THE `[VERIFIED FINDINGS]` BLOCK (mục 4a) live HERE:
 *   1. the `file:line` sits ON THE SAME LINE as the `[CONFIRMED]` verdict;
 *   2. ALL 100% of the verified entries reach the final report (never drop one);
 *   3. a `[#ID]` carries ONLY what the KB entry `#ID` really holds — the
 *      content of another id is NEVER borrowed from memory.
 *
 * The block itself is rendered by the blocking path only (it needs the index);
 * the async path carries these three rules without the data.
 */
export const WORKER_FINDINGS_CITATION_CONTRACT =
  '[CITATION CONTRACT] every [CONFIRMED] line carries path/to/file.ts:line ON THE SAME LINE (never on the next one); '
  + '[CONFIRMED] belongs to a finding line, never to a section title; '
  + 'the FINAL report contains ALL 100% verified:true entries (the [VERIFIED FINDINGS] block) — never drop one; '
  + 'when you cite [#ID], use ONLY the file/function that KB entry #ID really holds (recall / [VERIFIED FINDINGS]) — '
  + 'NEVER borrow the content of another #ID from memory.';

/**
 * SA4E-445 Vòng 2.5 — the QA RUNTIME-CHECK contract was MOVED to the qa-agent
 * ROLE LENS (`role-guidance-data.ts` → `ROLE_GUIDANCE['qa-agent']`).
 *
 * WHY (not "added as a separate block"): the 16K leaf worker loadout has a
 * PINNED budget (blueprint PHẦN 6 / Z1 — `systemPrompt + tools + user#1`
 * ≤ 8.400 chars, asserted by `sa4e-445-12factors-16k.test.ts`). A separate
 * 449-char block pushed the qa brief to 8.773 chars ⇒ the budget FAILED. The
 * contract is a ROLE rule ("what a qa reviewer looks for" + "what makes a qa
 * finding valid") ⇒ it belongs in the role lens, where it REPLACES the clause
 * it overlaps instead of being appended (the model reads it ONCE).
 *
 * THE MEASURED DEFECTS it addresses (UAT r2): the `qa-agent` reported
 * `FINDINGS: 0` on `e2e/src/screenplay/interactions` — it asked "is the
 * assertion vacuous?" and never "is every await BOUNDED?" ⇒ it missed the
 * golden defect (`WaitForText.ts:21` — the first `actor.answer` ignores the
 * `deadline`); and it reported a defect on a symbol that does not exist in the
 * repo (`pxVal`) ⇒ the host rejected it (`[SYSTEM-CHECK UNVERIFIED]`).
 */

/**
 * SA4E-445 P3.5 — coordinator directive for PARALLEL parent+worker execution.
 * Unlike the verify directive (parent waits for workers), here the parent WORKS
 * on its OWN scope while workers run — sharing the load to finish faster.
 *
 * SA4E-445 v2.2 — guardrail: the directive ONLY applies in async mode (main
 * has a narrow slice it can work on while workers run the rest). In blocking
 * mode (team reviews / coordination), the parent WAITS for workers — the
 * blocking summary already carries the WORKER_FINDINGS_VERIFY_DIRECTIVE.
 * Do NOT inject this directive when mode === 'blocking'.
 */
export const WORKER_PARALLEL_DIRECTIVE =
  'YOUR JOB NOW — you are the COORDINATOR working IN PARALLEL with workers (share the load, do NOT just wait): ' +
  '(1) Work on YOUR scope NOW — use read_code_block + grep on your assigned area; do NOT idle. ' +
  '(2) Workers are reviewing the OTHER scopes; when they finish you get an INDEX of their KB findings — ' +
  'read them with worker_findings_recall(query). ' +
  '(3) When ALL finish, MERGE your findings with theirs into ONE final report (tag [CONFIRMED]/[REFUTED]/[CORRECTED]). ' +
  '(4) Report gaps honestly; do NOT re-do the whole task yourself.';