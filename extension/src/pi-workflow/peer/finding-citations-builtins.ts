/**
 * SA4E-445 — the JS/TS/Node/Web runtime built-ins that are NOT workspace symbols.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r2`, tab `cf1140d9`, kb `#654276`):
 * the worker report cited `e2e/src/screenplay/interactions/withWorkbench.ts:37`
 * and described the symptom as "an uncaught `TypeError` at `getWorkbench()`".
 * Every file, line and symbol was REAL, but `TypeError` matches the
 * PascalCase rule of `looksLikeCodeSymbol` and exists nowhere in the
 * repository ⇒ the host reported
 * `[SYSTEM-CHECK UNVERIFIED — not found: TypeError]` and DROPPED a real
 * finding (the live G4 row of the scope).
 *
 * A runtime built-in can never be "not found" in the workspace: it is part of
 * the LANGUAGE, not of the repository. The list is LOWERCASE (the lookup
 * lower-cases the name).
 *
 * The check stays strict for a workspace symbol: an invented
 * `FakeCustomError` is NOT in this list ⇒ it is still extracted ⇒ it still
 * fails the verification.
 */

/** The error classes of the JS runtime (and the DOM/Node ones). */
const ERROR_CLASSES = [
  'error', 'typeerror', 'referenceerror', 'rangeerror', 'syntaxerror',
  'urierror', 'evalerror', 'aggregateerror', 'aborterror', 'domexception',
  'assertionerror',
];

/** The built-in globals of the JS/Node/Web runtime. */
const RUNTIME_GLOBALS = [
  'arraybuffer', 'sharedarraybuffer', 'dataview', 'uint8array', 'int32array',
  'float64array', 'readonlyarray', 'weakmap', 'weakset', 'weakref', 'regexp',
  'urlsearchparams', 'abortcontroller', 'abortsignal', 'readablestream',
  'writablestream', 'textencoder', 'textdecoder', 'bigint', 'settimeout',
  'setinterval', 'cleartimeout', 'clearinterval', 'parseint', 'parsefloat',
  'isnan', 'isfinite', 'encodeuricomponent', 'decodeuricomponent',
  'structuredclone',
];

/** Every runtime built-in (lowercase). */
export const BUILTIN_RUNTIME_TOKENS = new Set<string>([...ERROR_CLASSES, ...RUNTIME_GLOBALS]);

/**
 * The JS/TS runtime GLOBAL OBJECTS — the OWNER of a dotted token.
 *
 * LIVE EVIDENCE (the live r18 run of SA4E-445): a REAL finding was downgraded
 * with `[SYSTEM-CHECK UNVERIFIED — not found: Number.MAX_SAFE_INTEGER, NaN]`
 * because `extractCitations()` treats EVERY backticked token that contains a
 * dot as a workspace symbol. `Object.keys`, `Math.round` and
 * `Number.MAX_SAFE_INTEGER` are part of the LANGUAGE ⇒ they can never be
 * "not found" in the repository.
 *
 * The lookup is LOWERCASE (the caller lower-cases the owner).
 */
const RUNTIME_GLOBAL_OBJECTS = new Set([
  'number', 'object', 'array', 'math', 'json', 'string', 'boolean', 'promise',
  'date', 'regexp', 'map', 'set', 'weakmap', 'weakset', 'symbol', 'bigint',
  'intl', 'reflect', 'proxy', 'console', 'process', 'buffer', 'typedarray',
  'int8array', 'uint8array', 'uint8clampedarray', 'int16array', 'uint16array',
  'int32array', 'uint32array', 'float32array', 'float64array', 'bigint64array',
  'biguint64array', 'arguments', 'globalthis',
]);

/**
 * The language LITERALS — a value of the language, never a workspace symbol.
 *
 * `NaN` matches the camelCase rule of `looksLikeCodeSymbol` and exists
 * nowhere in the repository ⇒ the host reported `not found: NaN` and dropped
 * a REAL finding (the live r18 run).
 */
const LANGUAGE_LITERALS = new Set([
  'nan', 'infinity', 'undefined', 'null', 'true', 'false',
]);

/** True when the name is a JS/TS/Node/Web runtime built-in (never a symbol). */
export function isBuiltinRuntimeToken(name: string): boolean {
  return BUILTIN_RUNTIME_TOKENS.has((name ?? '').toLowerCase());
}

/**
 * True when a token belongs to the LANGUAGE, not to the workspace:
 *   - the OWNER of a dotted token is a runtime global (`Object.keys`,
 *     `Number.MAX_SAFE_INTEGER`, `Math.round`, `JSON.parse`, …);
 *   - the token (or the owner of a dotted token) is a language literal
 *     (`NaN`, `Infinity`, `undefined`, `null`, `true`, `false`).
 */
export function isLanguageBuiltinToken(name: string): boolean {
  const raw = (name ?? '').trim();
  if (!raw) return false;
  const owner = raw.split('.')[0] ?? '';
  const lower = owner.toLowerCase();
  if (RUNTIME_GLOBAL_OBJECTS.has(lower)) return true;
  return LANGUAGE_LITERALS.has(lower);
}
