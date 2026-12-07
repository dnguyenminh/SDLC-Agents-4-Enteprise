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

/** True when the name is a JS/TS/Node/Web runtime built-in (never a symbol). */
export function isBuiltinRuntimeToken(name: string): boolean {
  return BUILTIN_RUNTIME_TOKENS.has((name ?? '').toLowerCase());
}
