/**
 * B2 — scope-affinity tables used to pair agent roles with code scopes.
 * `scopeHints` raise a role's score for a path; `avoidScopeHints` lower it
 * (e.g. an architect must not be pointed at an e2e test folder).
 * Group C adds the responsibility tables (`does`, `doesNot`, `cannotExecute`).
 */
import { z } from 'zod';

/** Affinity keywords for one role. */
export interface RoleScopeKeywords {
  scopeHints: readonly string[];
  avoidScopeHints: readonly string[];
}

/** A role paired with the single scope it owns. */
export interface RoleScopeAssignment {
  role: string;
  scope: string;
}

/**
 * Shape of one ROLE_KEYWORDS entry. Group C adds only `does`, `doesNot` and `cannotExecute`
 * (defaulted so older shapes validate).
 */
export const RoleKeywordsSchema = z.object({
  scopeHints: z.array(z.string().min(1)).max(40),
  avoidScopeHints: z.array(z.string().min(1)).max(40),
  does: z.array(z.string().min(1)).max(40),
  doesNot: z.array(z.string().min(1)).max(20),
  cannotExecute: z.boolean().default(false),
});
export type RoleKeywords = z.infer<typeof RoleKeywordsSchema>;

/** Path tokens that mark test code. */
export const TEST_TOKENS: string[] = ['e2e', 'test', 'tests', '__tests__', 'spec', 'features'];

/**
 * GENERIC path tokens — they mark a PRODUCTION source tree, not a domain.
 *
 * SA4E-445 vá 4 (P0, mục 3): the generic tokens count as ONE hit (the whole
 * group) so that a production tree can never outrank a DOMAIN token:
 * `backend/src/auth` belongs to the security lens (`auth`), NOT to the dev
 * lens (`backend` + `src`). Without the group, the dev lens scored 2 and the
 * security lens 1 ⇒ the auth scope was taken away from `security-agent`.
 */
export const GENERIC_SCOPE_TOKENS: readonly string[] = [
  'src', 'backend', 'extension', 'lib', 'utils', 'handlers', 'helpers', 'common', 'shared', 'app',
];

/** Affinity + responsibility table (Appendix B of the overhaul plan, design-c 6.1). */
export const ROLE_KEYWORDS: Readonly<Record<string, RoleKeywords>> = {
  'qa-agent': {
    // SA4E-445 vá 4 (P0, mục 3): the Screenplay folders are QA territory
    // (`interactions` / `tasks`) — LIVE EVIDENCE (session `979fa5f4`): the
    // golden defects live in `e2e/src/screenplay/interactions`.
    scopeHints: ['e2e', 'test', 'tests', '__tests__', 'spec', 'features', 'step_definitions', 'playwright', 'wdio', 'cypress', 'vitest', 'screenplay', 'interactions', 'tasks'],
    avoidScopeHints: [],
    does: ['test', 'stp', 'stc', 'test case', 'verify', 'regression', 'coverage', 'report'],
    doesNot: ['brd', 'fsd', 'tdd', 'code'],
    cannotExecute: false,
  },
  'security-agent': {
    // SA4E-454 role diversity: `admin` / `policy` / `rbac` / `acl` are the
    // security lens of an admin/policy surface (no GENERIC token added — the
    // `backend/src/auth` → 1 score contract stays intact).
    scopeHints: ['auth', 'security', 'crypto', 'jwt', 'oauth', 'secrets', 'middleware', 'permission', 'sandbox', 'guard', 'admin', 'policy', 'rbac', 'acl'],
    avoidScopeHints: [],
    does: ['security', 'owasp', 'vulnerability', 'pentest', 'audit', 'cve', 'injection', 'review'],
    doesNot: ['code', 'feature'],
    cannotExecute: false,
  },
  'devops-agent': {
    scopeHints: ['.github', 'docker', 'ci', 'deploy', 'infra', 'scripts', 'k8s', 'helm', 'terraform', 'pipeline', 'release'],
    avoidScopeHints: TEST_TOKENS,
    does: ['deploy', 'ci', 'cd', 'docker', 'pipeline', 'release', 'infra', 'dpg', 'rln'],
    doesNot: ['brd', 'fsd', 'tdd', 'stp', 'code'],
    cannotExecute: false,
  },
  'ui-agent': {
    // SA4E-454 role diversity: the UI lens of the chat panel / webview assets.
    // `backend` joins the avoid list (doesNot already bans it) so a ui-agent is
    // NEVER pointed at a production backend scope.
    scopeHints: ['webview', 'svelte', 'ui', 'components', 'css', 'styles', 'assets', 'wireframe', 'frontend', 'pages', 'html', 'chat-panel', 'webview-assets', 'panels', 'sidebar'],
    avoidScopeHints: [...TEST_TOKENS, 'backend'],
    does: ['wireframe', 'mockup', 'ui', 'ux', 'layout', 'design system', 'prototype'],
    doesNot: ['backend', 'tdd', 'stp'],
    cannotExecute: false,
  },
  'ta-agent': {
    // SA4E-454 role diversity: the API/integration lens (server/proxy/routing).
    scopeHints: ['api', 'routes', 'contracts', 'openapi', 'schema', 'integration', 'mcp', 'protocol', 'rest', 'endpoints', 'server', 'proxy', 'tool-router', 'connection'],
    avoidScopeHints: [],
    does: ['technical review', 'fsd', 'api contract', 'integration', 'pseudocode', 'review'],
    doesNot: ['brd', 'tdd', 'code', 'test'],
    cannotExecute: false,
  },
  'sa-agent': {
    // SA4E-454 role diversity: the architecture lens (DI/bootstrap/RAG/KB).
    scopeHints: ['architecture', 'design', 'modules', 'core', 'engine', 'services', 'domain', 'models', 'database', 'db', 'di', 'bootstrap', 'pi-workflow', 'rag', 'knowledge'],
    avoidScopeHints: TEST_TOKENS,
    does: ['design', 'architecture', 'tdd', 'component', 'diagram', 'discrepancy', 'review'],
    doesNot: ['brd', 'fsd', 'code', 'test'],
    cannotExecute: false,
  },
  'ba-agent': {
    scopeHints: ['docs', 'documents', 'requirements', 'brd', 'fsd', 'stories'],
    avoidScopeHints: TEST_TOKENS,
    does: ['requirement', 'brd', 'fsd', 'user story', 'acceptance', 'business', 'use case'],
    doesNot: ['tdd', 'code', 'test', 'stp', 'dpg'],
    cannotExecute: false,
  },
  'dev-agent': {
    // SA4E-445 vá 4 (P0, mục 3) — LIVE EVIDENCE (session `979fa5f4`): the
    // production code (`backend/src/modules/pega/expression`,
    // `backend/src/modules/pega/semantic`) was handed to `qa-agent` because
    // the dev lens had NO production hint ⇒ every production scope scored 0
    // and the TIE was resolved by the decider's positional order (qa first).
    // The dev lens now owns the production source trees; the test trees are
    // explicitly AVOIDED (they belong to the qa lens).
    // SA4E-454 role diversity: the ARCHITECTURE tokens (`modules`, `services`,
    // `engine`) are REMOVED — they belong to the sa lens, and keeping them let
    // dev-agent win `backend/src/modules` (domain + generic = 2) over sa-agent
    // (1) and starve every specialist on a generic production tree.
    scopeHints: ['src', 'backend', 'extension', 'expression', 'semantic', 'parser', 'evaluator', 'analyzer', 'operators', 'lib', 'utils', 'handlers'],
    avoidScopeHints: TEST_TOKENS,
    does: ['implement', 'code', 'fix', 'refactor', 'unit test', 'ug', 'build'],
    doesNot: ['brd', 'fsd', 'tdd', 'stp', 'dpg'],
    cannotExecute: false,
  },
  'sm-agent': {
    scopeHints: [],
    avoidScopeHints: [],
    does: ['coordinate', 'status', 'jira', 'phase', 'plan', 'delegate'],
    doesNot: ['code', 'test', 'document', 'brd', 'fsd', 'tdd'],
    cannotExecute: true,
  },
};

