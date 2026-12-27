/**
 * SA4E-445 — extraction of the citations a finding makes.
 *
 * A worker report cites its evidence as `path/file.ts:12-20` (sometimes with
 * an en-dash or a comma list) and as backticked symbols (`report.report`).
 * The system check works on those citations, so the parsing lives in ONE
 * module shared by the verifier, the line-content check and the round-conflict
 * detector — three parsers would drift apart (the SA4E-445 D3 lesson: the
 * verifier and `read_code_block` resolved paths differently and 4/4 findings
 * were wrongly downgraded).
 *
 * The EXAMPLE-TOKEN rules (an illustrative backticked token is NOT a
 * citation) live in `finding-citations-example.ts` — one concern per file.
 */
import { isBuiltinRuntimeToken, isLanguageBuiltinToken } from './finding-citations-builtins.js';
import { isExampleToken, literalRegions } from './finding-citations-example.js';

/**
 * file citations — the line suffix is dropped.
 *
 * SA4E-445 vá 4 (P0, mục 1a) — the negative lookahead `(?![A-Za-z0-9_$])`
 * after the extension: a Pega PROPERTY is not a file. LIVE EVIDENCE (session
 * `979fa5f4`, tab `14141674`, kb `#653405`): the worker cited the property
 * `shape.pyFlowActionName` ⇒ the old pattern cut it into the file `shape.py`
 * ⇒ the host reported `[SYSTEM-CHECK UNVERIFIED — not found: shape.py]` and
 * the REAL finding was downgraded. The same defect hit `row.pyCondition` and
 * `json.pyTargetProperty`.
 */
export const FILE_RE =
  /([\w.@/-]+\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh))(?![A-Za-z0-9_$])(?::\d[\d,\s-]*)?/g;

/** file:line citations WITH the line spec — a range (`12-20`) or a list (`84,108`). */
export const CITE_RE =
  /([\w.@/-]+\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh)):(\d+(?:\s*[-–—,]\s*\d+)*)/g;

/** Backticked code spans — the worker's explicit symbol citations. */
const BACKTICK_RE = /`([^`\n]{1,120})`/g;

/** Bare `function name(` declarations (name captured). */
const FUNCTION_RE = /\bfunction\s+([A-Za-z_$][\w$]{2,})\s*\(/g;

/** Refs ending in a source extension are files, never symbols. */
const FILE_LIKE = /\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh)$/i;

/** Bounds — a finding must stay cheap to verify. */
const MAX_REFS = 12;

/** One cited line range. */
export interface Range { start: number; end: number }

/** One cited file + its line ranges. */
export interface Cite { rel: string; ranges: Range[] }

/** Strip a leading `./` from a cited path. */
export function cleanFile(raw: string): string {
  return raw.replace(/^\.\//, '');
}

/** Tokens that look like symbols but are prose/tool/severity keywords, not code identifiers. */
const NON_SYMBOL_TOKENS = new Set([
  'mem_search', 'mem_get', 'mem_ingest', 'code_search', 'read_code_block',
  'get_curated_context', 'find_tools', 'execute_dynamic_tool', 'worker_findings_recall',
  'peer_agents', 'peer_wait', 'peer_status', 'peer_send', 'peer_spawn_tab', 'peer_spawn_parallel',
  'onclick', 'onload', 'onerror', 'onmouseover', 'onfocus', 'onsubmit',
  'confirmed', 'unverified', 'refuted', 'critical', 'high', 'medium', 'low', 'info',
  'true', 'false', 'null', 'undefined', 'none', 'get', 'post', 'put', 'delete', 'patch',
]);

/** True when a backticked token looks like a real code symbol (function, method, class). */
function looksLikeCodeSymbol(name: string, raw: string): boolean {
  if (NON_SYMBOL_TOKENS.has(name.toLowerCase())) return false;
  // SA4E-445 round 5: a JS/TS/Node/Web runtime built-in (`TypeError`,
  // `AbortController`, …) is part of the LANGUAGE, not of the workspace ⇒ it
  // can never be "not found" in the repository. LIVE EVIDENCE (live run
  // `preuat-qwen16k-r2`, tab `cf1140d9`, kb `#654276`): the real finding was
  // downgraded to `[SYSTEM-CHECK UNVERIFIED — not found: TypeError]`.
  if (isBuiltinRuntimeToken(name)) return false;
  // SA4E-445 P0-2: a token owned by a RUNTIME GLOBAL (`Object.keys`,
  // `Number.MAX_SAFE_INTEGER`, `Math.round`) and the language literals
  // (`NaN`, `Infinity`, `undefined`, `null`, `true`, `false`) are part of the
  // LANGUAGE, not of the workspace ⇒ they can never be "not found" there.
  // LIVE EVIDENCE (the live r18 run): a REAL finding was downgraded with
  // `[SYSTEM-CHECK UNVERIFIED — not found: Number.MAX_SAFE_INTEGER, NaN]`.
  if (isLanguageBuiltinToken(name)) return false;
  if (/\(.*\)$/.test(raw)) return true; // function call: foo(...)
  if (name.includes('.')) return true; // member access: obj.method
  return /[a-z][A-Z]/.test(name) || /^[A-Z][a-z]+[A-Z]/.test(name); // camelCase or PascalCase
}

/** A backticked symbol: `name`, `name(...)`, `ns.name(...)` — never a path or prose token. */
function symbolOf(raw: string): string | undefined {
  const t = raw.trim();
  if (t.includes('/') || t.includes('\\') || FILE_LIKE.test(t)) return undefined;
  const m = /^([A-Za-z_$][\w$.]{2,})\s*(?:\(.*\))?$/.exec(t);
  const name = m?.[1]?.replace(/\.$/, '');
  return name && looksLikeCodeSymbol(name, t) ? name : undefined;
}

/**
 * Y4: lines that are system notes or explicit read-denials — never a claim.
 * Their file/symbol mentions must NOT be extracted as citations to verify.
 * NOTE: `REFUTED` / "does not exist" are intentionally NOT here — a verifier
 * report that REFUTES a fabricated file while confirming it READ a real file
 * (W3) must still extract that real file. Pure ENOENT/read-denial lines are
 * dropped (the `ENOENT` token covers "jwt.ts does not exist (ENOENT)").
 */
const NON_CLAIM_LINE_RE =
  /^>\s*\[SYSTEM-CHECK\s+(?:REMOVED|UNVERIFIED)\b|\[SYSTEM-CHECK\s+(?:REMOVED|UNVERIFIED)\b|\b(?:failed\s+ENOENT|ENOENT|did not read|could not (?:open|read)|OUT_OF_SCOPE|returned\s+(?:interface|no\s+results|empty))\b/i;

/** Drop non-claim lines (system notes / denials) before scanning for citations. */
function scannableText(text: string): string {
  return text.split('\n').filter((line) => !NON_CLAIM_LINE_RE.test(line)).join('\n');
}

/** String-literal regions of require('…') / import('…') calls (dot 8.2 Muc 3b). */
function requireStringRegions(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const m of text.matchAll(/(?:require|import)\(\s*(['"])([\w@./-]+)\1/g)) {
    const start = m.index! + m[0].indexOf(m[2]!);
    out.push([start, start + m[2]!.length]);
  }
  return out;
}

/** A `<pkg>/package.json` INSIDE require/import is a module path, not a workspace file. */
function isPackageJsonRequireSubpath(requires: Array<[number, number]>, f: string, idx: number): boolean {
  if (!/^[\w@.-]+\/package\.json$/i.test(f)) return false;
  if (/^\.{1,2}\//.test(f) || f.startsWith('/')) return false;
  return requires.some(([a, b]) => idx >= a && idx < b);
}

/**
 * Every file/symbol a finding text cites (bounded, deduped).
 * @param text - Stored worker findings (or a recalled excerpt)
 */
export function extractCitations(text: string): { files: string[]; symbols: string[] } {
  const scan = scannableText(text);
  const files = new Set<string>();
  const symbols = new Set<string>();
  // SA4E-454 dot 8.2 Muc 3b (Dogfood #3 F-04): `require('zod/package.json')`
  // quotes a MODULE subpath — checking it as a workspace file fails the REAL
  // finding. Workspace paths (./x, ../x, /x, extension/package.json as prose)
  // are still extracted and verified.
  const requires = requireStringRegions(scan);
  for (const m of scan.matchAll(FILE_RE)) {
    const f = cleanFile(m[1]!);
    if (!f.includes('node_modules') && !isPackageJsonRequireSubpath(requires, f, m.index ?? 0)) files.add(f);
  }
  const regions = literalRegions(scan);
  for (const m of scan.matchAll(BACKTICK_RE)) {
    const s = symbolOf(m[1]!);
    if (s && !isExampleToken(scan, m, s, regions)) symbols.add(s);
  }
  for (const m of scan.matchAll(FUNCTION_RE)) symbols.add(m[1]!);
  return { files: [...files].slice(0, MAX_REFS), symbols: [...symbols].slice(0, MAX_REFS) };
}

/** Flat list of every citation in a finding body (for round comparison). */
export function refsOf(text: string): string[] {
  const c = extractCitations(text);
  return [...c.files, ...c.symbols];
}

/** Parse `104-105`, `104–105`, `84,108,120` into line ranges. */
export function parseRanges(spec: string): Range[] {
  return spec.split(',').map((part) => {
    const pair = /(\d+)\s*[-–—]\s*(\d+)/.exec(part);
    if (pair) {
      const a = Number(pair[1]);
      const b = Number(pair[2]);
      return { start: Math.min(a, b), end: Math.max(a, b) };
    }
    const n = Number(part.trim());
    return { start: n, end: n };
  }).filter((r) => Number.isFinite(r.start) && r.start > 0);
}

/** Every file citation of a text with its line ranges (files without a line are skipped). */
export function citesOf(text: string): Cite[] {
  const byFile = new Map<string, Range[]>();
  for (const m of text.matchAll(CITE_RE)) {
    const rel = cleanFile(m[1]!);
    const ranges = parseRanges(m[2]!);
    if (ranges.length === 0) continue;
    byFile.set(rel, [...(byFile.get(rel) ?? []), ...ranges]);
  }
  return [...byFile].map(([rel, ranges]) => ({ rel, ranges }));
}
