/**
 * SA4E-445 worker review (tab `72549e68`) — PegaBuiltinFunctions name resolution.
 *
 * Pega resolves builtin function names CASE-INSENSITIVELY (`@if` ≡ `@IF` ≡ `@If`).
 * The whitelist used to be a case-sensitive `Map.get`, so a valid expression like
 * `@if(cond, a, b)` threw FUNCTION_NOT_ALLOWED while `@If` worked.
 */
import { describe, expect, it } from 'vitest';
import { PegaBuiltinFunctions, PegValue, PegExpressionError } from '../PegaExpressionAst.js';
import { ExprNodeEvaluator } from '../ExprNodeEvaluator.js';
import { ExpressionParser } from '../ExpressionParser.js';

describe('PegaBuiltinFunctions — case-insensitive whitelist (SA4E-445)', () => {
  it('accepts every casing of a whitelisted builtin', () => {
    for (const name of ['@If', '@if', '@IF', '@iF']) {
      const out = PegaBuiltinFunctions.call(name, [PegValue.bool(true), PegValue.number(1), PegValue.number(2)]);
      expect(out.number).toBe(1);
    }
  });

  it('isWhitelisted agrees with call() on casing', () => {
    expect(PegaBuiltinFunctions.isWhitelisted('@if')).toBe(true);
    expect(PegaBuiltinFunctions.isWhitelisted('@IF')).toBe(true);
    expect(PegaBuiltinFunctions.isWhitelisted('@If')).toBe(true);
    expect(PegaBuiltinFunctions.isWhitelisted('@CurrentDate')).toBe(true);
    expect(PegaBuiltinFunctions.isWhitelisted('@currentdate')).toBe(true);
  });

  it('still throws FUNCTION_NOT_ALLOWED for a genuinely unknown function', () => {
    expect(() => PegaBuiltinFunctions.call('@definitelyNotABuiltin', [])).toThrow(PegExpressionError);
    expect(() => PegaBuiltinFunctions.call('@definitelyNotABuiltin', [])).toThrow(/not in whitelist/);
  });

  it('library-qualified keys normalize as a whole (separator kept)', () => {
    // '@LIB.FN' normalizes to '@lib.fn' — a DIFFERENT key from the plain builtins,
    // so a library-qualified call must still resolve through the same rule.
    expect(PegaBuiltinFunctions.isWhitelisted('@LIB.FN')).toBe(false);
    expect(PegaBuiltinFunctions.isWhitelisted('@if')).toBe(true);
  });

  it('end-to-end: lower-case @if parses AND evaluates (the case that used to throw)', () => {
    const evaluator = new ExprNodeEvaluator();
    // @if(true, 1, 2) never touches the clipboard, so a stub context is safe.
    const ctx = { resolve: () => PegValue.null() } as never;
    const out = evaluator.eval(ExpressionParser.parseExpression('@if(true, 1, 2)'), ctx);
    expect(out.type).toBe('Number');
    expect(out.number).toBe(1);
  });

  it('end-to-end: upper-case @IF(true, 1, 2) evaluates identically', () => {
    const evaluator = new ExprNodeEvaluator();
    const ctx = { resolve: () => PegValue.null() } as never;
    const out = evaluator.eval(ExpressionParser.parseExpression('@IF(false, 1, 2)'), ctx);
    expect(out.number).toBe(2);
  });
});
