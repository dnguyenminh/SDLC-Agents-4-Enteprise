/**
 * expressionStrings.ts — shared string-lexeme decoding for the Pega expression module.
 *
 * The lexer (grammar/PegaExpr.g4:147-151) accepts escape sequences inside STRING/CHAR
 * bodies — `ESC : '\\' ( ["'\\bfnrt] | uXXXX )` — so the raw token text carries the
 * backslashes. The RUNTIME value must be the DECODED text: `unquote` used to strip only
 * the surrounding quotes, which left `\n` as a literal backslash-n in the evaluated
 * PegValue (found during the SA4E-445 worker review, tab `72549e68`).
 *
 * ONE shared implementation on purpose: the module has TWO parse pipelines
 * (ExpressionParser → ExpressionAstBuilder and pega-expr/parser → pega-expr/astBuilder)
 * and this bug had already drifted into both. A single helper makes that impossible
 * for this function.
 */

/** The escape sequences the grammar's ESC rule accepts (single-char escapes). */
const ESCAPE_MAP: Readonly<Record<string, string>> = {
  '"': '"',
  "'": "'",
  '\\': '\\',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

/**
 * Strip the surrounding quotes from a STRING/CHAR lexeme and decode its escape
 * sequences exactly as the grammar's ESC rule defines them.
 * @param raw The raw lexeme INCLUDING the surrounding quotes (e.g. `"a\nb"`, `'x'`)
 * @returns The decoded runtime text (e.g. `a` + newline + `b`, `x`)
 */
export function unquoteString(raw: string): string {
  if (!raw || raw.length < 2) return raw;
  const body = raw.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== '\\') { out += ch; continue; }
    const next = body[++i];
    if (next === undefined) { out += ch; break; }
    if (next === 'u') {
      const hex = body.slice(i + 1, i + 5);
      if (/^[0-9A-Fa-f]{4}$/.test(hex)) {
        out += String.fromCharCode(parseInt(hex, 16));
        i += 4;
      } else {
        // The lexer would have rejected a malformed \uXXXX — keep it literally.
        out += ch + next;
      }
      continue;
    }
    out += ESCAPE_MAP[next] ?? ch + next;
  }
  return out;
}
