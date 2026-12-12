/**
 * SA4E-445 fix #2 — CLAIM-level verification for injection findings.
 *
 * The sanitizer could only verify the CITATION of a [CONFIRMED] block (does
 * the cited file/line exist?). A CONFIRMED SQL-injection finding whose
 * citation points at a real — but unrelated — line therefore passed the
 * system-check and reached the coordinator as a confirmed vulnerability.
 *
 * UAT 2026-11-26 (tab 8cae5559): the report claimed
 * `backend/src/admin/routes/user.router.ts:10` is a "SQL LIKE injection" and
 * quoted `LIKE '%search%'`. The real query lives in
 * `backend/src/admin/services/user.service.ts:12` and is PARAMETERIZED
 * (`where += ' AND (username LIKE ? OR email LIKE ?)'` +
 * `params.push('%'+filters.search+'%')`). The quoted code did not exist in
 * any cited file, and the worker itself knew the query was safe.
 *
 * Rule enforced here — a CONFIRMED injection claim must be backed by a
 * QUERY-CONSTRUCTION SITE among its own citations:
 *   - no citation at all            → the claim has no evidence  → downgrade
 *   - no query-construction site     → the claim has no evidence  → downgrade
 *   - every query site is bound      → the claim is contradicted  → downgrade
 * The verdict is computed from the REAL source with the filesystem — never
 * from the model.
 */
import * as fs from 'node:fs';
import { resolveCitedFile } from '../../pi-agent/context-retrieval/workspace-path-resolver.js';
import { stripCrossValidationBlock } from './worker-report-shape.js';

/** file:line citations — the only evidence an injection claim may rely on. */
const CITE_RE = /([\w.@/-]+\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh)):(\d+)(?:-(\d+))?/g;

/** The block names an injection vulnerability type ("SQL LIKE injection", "SQLi"). */
const INJECTION_CLAIM_RE =
  /\b(?:sql[\s_-]*(?:\w+[\s_-]*)?injection|sqli|command[\s_-]*injection|code[\s_-]*injection|shell[\s_-]*injection|injection\s+(?:vulnerability|flaw|risk|point))\b/i;

/** A quoted span (single, double or backtick). */
const STRING_RE = /(['"`])((?:(?!\1)[\s\S])*?)\1/g;

/** A SQL statement or clause inside a string literal. */
const SQL_FRAGMENT_RE =
  /\b(?:SELECT\b|INSERT\s+INTO\b|UPDATE\s+[\w."`]+\s+SET\b|DELETE\s+FROM\b|FROM\s+["`\[]?\w|\bVALUES\s*\(|\bWHERE\b|\bLIKE\b|\bJOIN\b|\bUNION\s+(?:ALL\s+)?SELECT\b)/i;

/** A bound-value placeholder in a SQL fragment. */
const PLACEHOLDER_RE = /\?|\$\d+/;

/** An interpolated identifier inside a SQL fragment. */
const INTERPOLATION_RE = /\$\{\s*([A-Za-z_$][\w$]*)\s*\}/g;

/** A query builder that binds values structurally. */
const BUILDER_BIND_RE = /\.\s*(?:where|values|set|and|or|eq)\s*\(|\bparams\.push\s*\(|\beq\s*\(/i;

/** A raw query execution call. */
const QUERY_CALL_RE = /\.\s*(?:query|execute|raw|prepare)\s*\(|\b(?:knex|sequelize)\s*\(/i;

/** How many lines around a cited line are read as evidence. */
const CONTEXT_LINES = 2;

/** One cited line plus its surrounding context, read from the REAL source. */
interface CitedSite {
  ref: string;
  text: string;
}

/** Verdict of the claim-level injection check. */
export interface InjectionClaimVerdict {
  /** The block claims an injection vulnerability. */
  claimed: boolean;
  /** Why the claim is unsupported (undefined = the evidence supports it). */
  reason?: string;
  /** How many cited query-construction sites were inspected. */
  sites: number;
  /** How many of those sites bind their values. */
  parameterized: number;
}

/** Read the cited line (plus context) from the real file. */
function readSite(root: string, rel: string, line: number): CitedSite | null {
  const abs = resolveCitedFile(root, rel)?.absolute ?? null;
  if (!abs) return null;
  let lines: string[];
  try { lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/); } catch { return null; }
  const start = Math.max(0, line - 1 - CONTEXT_LINES);
  const end = Math.min(lines.length, line + CONTEXT_LINES);
  return { ref: `${rel}:${line}`, text: lines.slice(start, end).join('\n') };
}

/** Every file:line citation of the block, resolved against the workspace. */
function citedSites(text: string, root: string): CitedSite[] {
  const out: CitedSite[] = [];
  for (const m of text.matchAll(CITE_RE)) {
    const site = readSite(root, m[1]!, Number(m[2]!));
    if (site) out.push(site);
  }
  return out;
}

/** The SQL-carrying string literals of a site. */
function sqlFragments(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(STRING_RE)) {
    if (SQL_FRAGMENT_RE.test(m[2]!)) out.push(m[2]!);
  }
  return out;
}

/** The interpolated identifier is bound as a parameter elsewhere in the site. */
function isBoundParam(site: string, name: string): boolean {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pushed = new RegExp(`(?:params|values|args|bindings)\\s*\\.\\s*push\\s*\\([^)]*\\b${esc}\\b`);
  const built = new RegExp(`\\b${esc}\\s*\\+?=[^\\n]*\\?`);
  return pushed.test(site) || built.test(site);
}

/** A SQL fragment is safe when its value never comes from an unbound input. */
function fragmentIsSafe(fragment: string, site: string): boolean {
  const interps = [...fragment.matchAll(INTERPOLATION_RE)];
  if (interps.length === 0) return true;
  return interps.every((m) => isBoundParam(site, m[1]!));
}

/** True when the cited line builds a query (SQL fragment or query call). */
function isQuerySite(site: CitedSite): boolean {
  return sqlFragments(site.text).length > 0 || QUERY_CALL_RE.test(site.text);
}

/** True when the query binds its values (placeholder, builder or bound fragment). */
function isParameterized(site: CitedSite): boolean {
  const fragments = sqlFragments(site.text);
  if (fragments.length === 0) return false;
  if (!fragments.every((f) => fragmentIsSafe(f, site.text))) return false;
  return PLACEHOLDER_RE.test(site.text) || BUILDER_BIND_RE.test(site.text);
}

/**
 * Check a CONFIRMED block that claims an injection vulnerability.
 *
 * @param block - The verdict block (marker line + its evidence lines)
 * @param workspaceRoot - Real workspace root (repo)
 */
export function checkInjectionClaim(block: string, workspaceRoot: string): InjectionClaimVerdict {
  const text = stripCrossValidationBlock(block ?? '');
  if (!INJECTION_CLAIM_RE.test(text)) return { claimed: false, sites: 0, parameterized: 0 };
  const cites = citedSites(text, workspaceRoot);
  if (cites.length === 0) {
    return { claimed: true, reason: 'injection claim cites no file:line evidence', sites: 0, parameterized: 0 };
  }
  const sites = cites.filter((s) => isQuerySite(s));
  if (sites.length === 0) {
    return { claimed: true, reason: 'injection claim cites no query-construction site', sites: 0, parameterized: 0 };
  }
  const parameterized = sites.filter((s) => isParameterized(s)).length;
  if (parameterized === sites.length) {
    const reason = `injection claim cites only parameterized queries (${sites.length} site(s))`;
    return { claimed: true, reason, sites: sites.length, parameterized };
  }
  return { claimed: true, sites: sites.length, parameterized };
}
