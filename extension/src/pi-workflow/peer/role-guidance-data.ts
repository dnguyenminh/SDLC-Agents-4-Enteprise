/**
 * B2 — per-role review guidance, grounded in `.code-intel/agents/{role}.md`
 * (capabilities / advertise lines). Pure data; rendering lives in role-guidance.ts.
 */
import type { RoleGuidance } from './models/role-guidance.js';

/** Guidance for the 8 reviewing roles. `sm-agent` coordinates and is not a reviewer. */
export const ROLE_GUIDANCE: Readonly<Record<string, RoleGuidance>> = {
  'ba-agent': {
    role: 'ba-agent',
    find: 'business requirements the code or docs do not satisfy: missing acceptance criteria, unhandled business rules, user-visible behavior that contradicts the ticket',
    readFirst: 'prior requirements via mem_search, then BRD/FSD/README/docs and validation messages via code_search + read_code_block',
    validFinding: 'it cites the requirement (US/AC/BR id or doc line) AND the file:line that contradicts or omits it',
  },
  'ta-agent': {
    role: 'ta-agent',
    find: 'API/contract drift: request/response shapes, error codes and integration points that differ from the spec, undocumented endpoints, missing boundary validation',
    readFirst: 'prior contracts via mem_search, then route/handler files, schemas (zod/OpenAPI) and adapters via code_search + read_code_block',
    validFinding: 'it shows spec text vs real signature (both file:line); a mismatch, not a style remark',
  },
  'sa-agent': {
    role: 'sa-agent',
    find: 'architecture/design defects: wrong layering, circular or leaking dependencies, SRP/OCP breaks, inconsistent data models, missing seams. Do NOT review tests or e2e code',
    readFirst: 'prior architecture notes via mem_search, then entry points, module boundaries, interfaces and data-model files via code_search + read_code_block',
    validFinding: 'it names the violated design rule and the two modules involved, with file:line each',
  },
  'dev-agent': {
    role: 'dev-agent',
    // SA4E-445 (final, r26) — THE ROLE LENS STAYS GENERAL.
    // The r25 (F4) wording added TWO clauses that were a 1-1 recipe for ONE
    // benchmark defect each ("the error CODE must contradict the condition/
    // message it reports", "a key-prefix list that swallows the object's own
    // metadata keys"). That is benchmark-overfitting: it leaks the expected
    // answer into the prompt instead of describing the ROLE ⇒ REVERTED
    // (2026-12-12, user decision). The lens below is the general role
    // description; no clause encodes a benchmark answer.
    find: 'concrete bugs: logic errors, null/edge cases, unhandled errors, race conditions, resource leaks, code-standard breaks (swallowed catch, oversize file/function)',
    readFirst: 'prior bug patterns via mem_search, then the functions in scope via code_search + read_code_block, then their callers via grep',
    validFinding: 'it gives a reproducible symptom (input -> wrong output/exception) and the root-cause line',
  },
  'qa-agent': {
    role: 'qa-agent',
    // SA4E-445 Vòng 2.5 (Lane 4): the QA RUNTIME-CHECK contract lives HERE,
    // in the role lens — it is a ROLE rule ("what a qa reviewer looks for" +
    // "what makes a qa finding valid"), so it belongs with the other qa rules.
    // WHY IT LIVES HERE (not as a separate prompt block): the leaf worker
    // loadout on a 16K window has a PINNED budget (blueprint PHẦN 6 / Z1 —
    // `systemPrompt + tools + user#1` ≤ 8.400 chars, asserted by
    // `sa4e-445-12factors-16k.test.ts`); a SEPARATE 449-char block pushed the
    // qa brief to 8.773 chars ⇒ the budget test FAILED. The contract therefore
    // REPLACES the lens clauses it overlaps instead of being appended — the
    // model reads it ONCE.
    //
    // SA4E-445 (final, r26) — THE LENS STAYS A ROLE RULE.
    // The live runs r22–r25 showed that a clause written as a 1-1 recipe for
    // ONE benchmark defect ("check the deadline BEFORE every await", "the
    // error CODE must match the operation", "a key-prefix list swallows own
    // metadata") is benchmark-overfitting: it leaks the expected answer into
    // the prompt and only shifts the variance. Those recipes were REVERTED
    // (2026-12-12, user decision). What stays are the GENERAL rules a qa
    // reviewer owns:
    //   - GUARD paths: an await that can block past its deadline is a defect;
    //     an await with NO timeout/deadline of its own is NOT a defect by
    //     itself (the false positive it caused in r24);
    //   - the null-guard bar: a defect only when the DECLARED TYPE admits
    //     null/undefined;
    //   - the Screenplay semantics (Task = ACTION, Question = ASSERTION).
    find: 'coverage/spec gaps: untested/flaky/vacuous tests, missing edge cases; GUARD paths (an await that can block past its deadline; an await with NO timeout/deadline of its own is NOT a defect by itself)',
    readFirst: 'prior test/QA knowledge via mem_search, then test files, fixtures and sources via code_search + read_code_block (avoid whole-file read)',
    // SA4E-445 PHẦN 16 (`II5`): the Screenplay SEMANTICS.
    // LIVE EVIDENCE (UAT 2026-12-01, worker `qa-agent → e2e/src/screenplay/tasks`):
    // the worker reported "SendChatMessage.ts has no assertion ⇒ vacuous" — but
    // in Screenplay the Task IS the action and the Question IS the assertion;
    // a Task without an assertion is CORRECT design. The claim also cited a
    // call (`workbench.sendChatMessage(text)`) that does not exist in the file.
    // ⇒ two false positives, one of them a method mistake, not a tool bug.
    //
    // SA4E-445 Vòng 2.5 (Lane 4): the PROVABILITY bar of a qa finding — the
    // exact file:line, the exact trigger and the observable wrong behaviour
    // (a wrong guess costs more than a miss ⇒ `FINDINGS: 0`).
    //
    // SA4E-445 vá 4 (P0, mục 3c): the finding MUST be REPORTED in the
    // machine-readable form `FINDING: <file>:<line>` (the same form the
    // conclusion directive uses) and `FINDINGS: 0` is allowed ONLY when the
    // three elements (file:line + trigger + wrong behaviour) cannot all be
    // named.
    //
    // SA4E-445 (live r20) — THE NULL-GUARD BAR: the qa worker of the CLEAN
    // scope `e2e/src/screenplay/tasks` claimed 4 defects of the shape
    // "getWebviewByTitle returns null ⇒ `.open()` throws" and "executeCommand
    // returns null/undefined ⇒ `.setText()` throws". BOTH are FALSE — the real
    // typings are `getWebviewByTitle(title): Promise<WebView>` and
    // `executeCommand(command): Promise<InputBox | QuickOpenBox>` (NON-nullable,
    // the service THROWS when the command fails). ⇒ a missing null-guard is a
    // defect only when the TYPE admits null/undefined; an error that leaves a
    // Task is the test failing, not a defect.
    //
    // WORDING BUDGET (vá 4 regression fix): the phrases "the exact trigger"
    // and "the observable wrong behaviour" are PINNED by the Vòng 2.5 replay
    // (`sa4e-445-uat-vong25-replay-coordinator-polish.test.ts` MỤC 4-8) — the
    // compressed wording of vá 4 dropped them and the gate failed. The chars
    // are paid for by the `find`/`readFirst` compression above so the PINNED
    // 16K leaf budget (≤ 8.400 chars) still holds.
    //
    // SA4E-445 r25 (F3): the clause is compressed further (the Screenplay
    // clause loses the redundant `a Task with`) to pay for the GUARD exclusion
    // in `find` — the PINNED phrases (`the exact trigger`, `the observable
    // wrong behaviour`, `FINDING: <file>:<line>`, `FINDINGS: 0`) all stay.
    validFinding: 'it cites file:line, the exact trigger, the observable wrong behaviour, as FINDING: <file>:<line>, or report FINDINGS: 0. A null-guard defect needs the declared TYPE that admits null/undefined — quote or drop it. Screenplay: Task is the ACTION, Question is the ASSERTION — no assertion is CORRECT design',
  },
  'security-agent': {
    role: 'security-agent',
    find: 'OWASP Top 10 issues: authn/authz gaps, injection (SQL/command/path), secrets in code, unsafe deserialization, missing input validation, weak crypto, risky dependencies',
    readFirst: 'prior security rules via mem_search, then auth/middleware, input handlers, DB queries and config loading via code_search + read_code_block',
    validFinding: 'it gives the source -> sink path (file:line each), the impact and a fix',
  },
  'devops-agent': {
    role: 'devops-agent',
    find: 'CI/CD, Docker and deploy defects: unpinned images, root user, secrets in layers, missing health checks, non-reproducible builds, version drift, no rollback',
    readFirst: 'prior deploy notes via mem_search, then Dockerfile/compose, workflows and build/release scripts via read_code_block',
    validFinding: 'it cites the config line and the concrete failure or risk it causes',
  },
  'ui-agent': {
    role: 'ui-agent',
    find: 'UI/UX defects: missing loading/empty/error states, accessibility (labels, contrast, focus, keyboard), inconsistent components or design tokens, broken responsive layout',
    readFirst: 'prior UI rules via mem_search, then components/views, CSS/theme files and templates via code_search + read_code_block',
    validFinding: 'it cites the component file:line and the user-visible effect; no taste-only remarks',
  },
};

/** Used for unknown roles (dev-style bug review). */
export const GENERIC_ROLE_GUIDANCE: RoleGuidance = {
  ...ROLE_GUIDANCE['dev-agent']!,
  role: 'generic',
};
