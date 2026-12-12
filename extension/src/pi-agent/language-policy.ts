/**
 * SA4E-445 fix #6 — the LANGUAGE POLICY (two layers).
 *
 * WHY
 * The system used to parse NATURAL LANGUAGE to decide what a worker had
 * found ("no findings", "không phát hiện lỗ hổng"). A regex on prose is
 * language-bound: it silently fails on the next language and it hardcodes
 * vocabulary into the codebase.
 *
 * The fix is not a better regex — it is a LANGUAGE BOUNDARY:
 *
 *   INTERNAL layer   = ENGLISH, always.
 *     The task a coordinator delegates, the report a worker returns, the KB
 *     entry, the verdict tokens. This layer is a PROTOCOL: its language is
 *     fixed by contract, so parsing it is safe and reproducible.
 *
 *   PRESENTATION layer = the language of the user's request.
 *     Only the final answer the user reads in the chat is localised.
 *
 * The user still gets their own language; the machine layer stops being
 * multilingual, which also makes the KB embeddings coherent (one language)
 * and the KB keyword search usable.
 *
 * MACHINE TOKENS
 * The tokens that carry meaning across the boundary stay VERBATIM in every
 * language: `file:line` citations and the verdict tags `[CONFIRMED]` /
 * `[REFUTED]` / `[CORRECTED]`. They are tokens, not prose — localising them
 * would break the verifier and the sanitizer that read them.
 */

/** The language policy block appended to every role prompt. */
export const LANGUAGE_POLICY = [
  '## Language policy (SA4E-445)',
  '- INTERNAL layer = ENGLISH: your delegation task text, your report, your KB entries and your reply to the coordinator are always in English.',
  '- PRESENTATION layer = the language of the user\'s request: only the FINAL answer you give to the user in the chat is localised.',
  '- If you were delegated a task (you are a sub-agent), your ENTIRE reply is INTERNAL -> English, and it ends with the line "FINDINGS: <n>" (n = how many findings you reported, 0 if none).',
  '- Keep these tokens VERBATIM in every language: file:line citations, [CONFIRMED] / [REFUTED] / [CORRECTED].',
].join('\n');

/**
 * Append the language policy to a role prompt.
 *
 * Idempotent: a prompt that already carries the policy is returned unchanged.
 *
 * @param prompt - The role prompt
 */
export function withLanguagePolicy(prompt: string): string {
  if (!prompt) return prompt;
  if (prompt.includes('## Language policy')) return prompt;
  return `${prompt}\n\n${LANGUAGE_POLICY}`;
}
