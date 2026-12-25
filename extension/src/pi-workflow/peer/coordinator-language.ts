/**
 * SA4E-445 Vòng 2.5 — the REPORT LANGUAGE flag of a coordinator.
 *
 * THE MEASURED DEFECT (UAT r2, coordinator `6b5f26a7`): the user asked in
 * Vietnamese (`/sm-agent phối hợp team review đúng 4 scope …`) and the FINAL
 * report was written in ENGLISH ⇒ the coordinator violated rule (7) of
 * `WORKER_FINDINGS_VERIFY_DIRECTIVE` ("Write the FINAL report in the EXACT
 * language of the ORIGINAL USER REQUEST").
 *
 * WHY A SEPARATE LINE (and not a rule inside the directive): the directive is
 * pinned at ≤1.200 chars with every phrase asserted by the existing suites —
 * the language MUST NOT be buried in rule (7) of a 1.200-char block that the
 * 16K model reads once. A short, LOUD, dedicated line right after the
 * directive is what the model actually obeys.
 *
 * WHY THE TAB KEYED STORE: the ORIGINAL USER REQUEST is known at the session
 * turn (`args.chatInput`) and at the auto-delegation (`task`) — but the
 * consolidated summary is built LATER (the async path finalises the workers in
 * a background task). The tab id is the only stable key of the coordinator
 * across both paths ⇒ the language is noted once per turn and read wherever
 * the summary is built.
 *
 * `isVietnameseTask` MOVED here (one source of truth) — the session-host
 * fallback report re-exports it, so its public path does not change.
 */

/** The Vietnamese diacritics (the report language follows the user request). */
const VIETNAMESE_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/** True when the ORIGINAL request was written in Vietnamese. */
export function isVietnameseTask(text?: string): boolean {
  return !!text && VIETNAMESE_RE.test(text);
}

/** The tab ids whose coordinator got a VIETNAMESE request. */
const viCoordinators = new Set<string>();

/** Remember the report language of the coordinator of this tab. */
export function noteCoordinatorLanguage(tabId: string | undefined, task?: string): void {
  if (!tabId) return;
  if (isVietnameseTask(task)) viCoordinators.add(tabId);
  else viCoordinators.delete(tabId);
}

/** True when the coordinator of this tab must report in Vietnamese. */
export function isVietnameseCoordinator(tabId: string | undefined): boolean {
  return !!tabId && viCoordinators.has(tabId);
}

/** The header of the language line (the pinned marker of the contract). */
export const REPORT_LANGUAGE_HEADER = '[REPORT LANGUAGE]';

/**
 * The language line of the coordinator prompt.
 *
 * @returns the line, or `undefined` when the request was not Vietnamese (the
 *          coordinator keeps the language of the request — no hard-coded one).
 */
export function coordinatorLanguageLine(tabId: string | undefined): string | undefined {
  if (!isVietnameseCoordinator(tabId)) return undefined;
  return `${REPORT_LANGUAGE_HEADER} VIETNAMESE — the FINAL report MUST be written in VIETNAMESE `
    + '(the ORIGINAL USER REQUEST is Vietnamese). Do NOT write the report in English or any other language.';
}

/**
 * SA4E-445 vá 4 (mục 4a) — the CLOSING directive (the LAST line of the summary).
 *
 * WHY A CLOSING LINE: the language line sits right after the directive, in the
 * MIDDLE of a long summary — the 16K coordinator read the scope table, the
 * citation contract and the verified findings AFTER it and wrote the report in
 * English (UAT r2). A directive that sits at the very END of the summary is
 * the LAST thing the model reads before it writes ⇒ it is the one that sticks.
 *
 * THE GAPS RULE: a scope with `STATUS: NO FINDINGS` is ALREADY REVIEWED CLEAN
 * — listing it under GAPS makes the coordinator report a gap that does not
 * exist (the r2 report had 2 GAPS for 2 clean scopes). Only `GAP` /
 * `UNVERIFIED` / `DEAD` belong in GAPS.
 *
 * THE LANGUAGE: the Vietnamese request gets the Vietnamese directive (the
 * report must follow the language of the ORIGINAL USER REQUEST); any other
 * request keeps the same GAPS rule in the language of the request.
 */
export const VI_CLOSING_DIRECTIVE =
  '⚠️ BẮT BUỘC: Viết TOÀN BỘ báo cáo cuối bằng TIẾNG VIỆT (theo ngôn ngữ yêu cầu gốc). '
  + 'Mọi scope có STATUS: NO FINDINGS là ĐÃ REVIEW SẠCH — TUYỆT ĐỐI KHÔNG đưa vào mục GAPS '
  + '(chỉ đưa scope STATUS: GAP / UNVERIFIED / DEAD vào GAPS). '
  + 'GIỮ NGUYÊN mức severity của bảng [HOST-VERIFIED STRUCTURED FINDINGS] — KHÔNG tự nâng LOW/MEDIUM lên HIGH/CRITICAL. '
  + 'TUYỆT ĐỐI KHÔNG đưa finding/scope có trạng thái REFUTED vào mục lỗi đã xác thực. '
  + 'Bảng [HOST-VERIFIED STRUCTURED FINDINGS] chỉ là HOST-SOURCE-CHECKED (quote khớp disk lúc submit) — '
  + 'verify ĐỘC LẬP là checker vòng sau; scope có checker CHẾT/UNVERIFIED thì KHÔNG ghi "đã xác thực 100%", hãy ghi "host-checked, verify độc lập THẤT BẠI/chưa xong". '
  + 'Bắt đầu thẳng vào tiêu đề báo cáo — KHÔNG mở đầu bằng câu thinking/meta tiếng Anh.';

export const EN_CLOSING_DIRECTIVE =
  '⚠️ MANDATORY: Write the ENTIRE final report in the language of the ORIGINAL USER REQUEST. '
  + 'Every scope with STATUS: NO FINDINGS is ALREADY REVIEWED CLEAN — NEVER list it under GAPS '
  + '(only scopes with STATUS: GAP / UNVERIFIED / DEAD belong in GAPS). '
  + 'KEEP the EXACT severity of the [HOST-VERIFIED STRUCTURED FINDINGS] table — NEVER inflate LOW/MEDIUM to HIGH/CRITICAL. '
  + 'NEVER put a REFUTED finding/scope into the confirmed-defects section. '
  + 'The [HOST-VERIFIED STRUCTURED FINDINGS] table is only HOST-SOURCE-CHECKED (quote matched disk at submit) — '
  + 'INDEPENDENT verification is the later-round checker; a scope whose checker DIED/UNVERIFIED must NEVER be claimed "100% verified" — state "host-checked, independent verification FAILED/pending". '
  + 'Start directly at the report title — NEVER open with an English thinking/meta sentence.';

/** The closing directive of the coordinator of this tab (never empty). */
export function coordinatorClosingDirective(tabId: string | undefined): string {
  return isVietnameseCoordinator(tabId) ? VI_CLOSING_DIRECTIVE : EN_CLOSING_DIRECTIVE;
}
