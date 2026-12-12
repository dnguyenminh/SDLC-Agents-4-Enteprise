/**
 * SA4E-445 / A8 — the shared character-per-token constant of the persona
 * compressor (the session budget gate estimates tokens as chars/4).
 *
 * It lives in its own module so the compressor and its deterministic
 * fallback cannot drift apart.
 */

/** Chars per token used by the persona budget estimate. */
export const CHARS_PER_TOKEN = 4;
