/**
 * SA4E-233 — ExpressionParser.test.ts
 *
 * Vitest port of the standalone tool's parser tests:
 *   - 13 real-world samples (expr.test.mjs): must parse without producing ErrorExpr.
 *   - 27 edge cases (edge.test.mjs): structural assertions on the resulting AST,
 *     including operator precedence, subscripts, function forms and round-trip stability.
 *
 * Runs in parallel to the existing hand-written parser (removal is GD2).
 */
import { describe, expect, it } from 'vitest';
import { ExpressionParser } from '../ExpressionParser.js';
import { exprToString } from './expressionEmit.js';
import type {
  BinaryOpNode, ConstantNode, ExprNode, FunctionCallNode, ReferenceNode, TernaryNode, UnaryOpNode,
} from '../expressionNodes.js';

/** Parse a Pega expression into the ANTLR-built ExprNode model. */
const parse = (src: string): ExprNode => ExpressionParser.parseExpression(src);

/** 13 real-world samples taken from the HRv2 rule set. */
const SAMPLES: string[] = [
  '@(Pega-RULES:ExpressionEvaluators).compareTwoValues(.Employee.Salary, ">", 0)',
  '.Employee.Salary/26',
  '.pxResults(1).pyLabel',
  'Param.inputVal == ""',
  '.OfferedSalary > .Position.MaximumSalary',
  'a && b || c',
  'x ? 1 : 2',
  '@baseclass',
  '!local.hasConditionPage && @IsInPageList(".OfferedSalary", ".pxPropertyName", pyPage.pzConditionProps)',
  '.a + .b * .c - 5',
  '@(Pega-RULES:ExpressionEvaluators).compareTwoNumbers(.OfferedSalary, ">", .Position.MaximumSalary)',
  '.list(<APPEND>).x',
  '.DentalPlan.EmployeeCost',
];

describe('SA4E-233 parseExpression — real-world samples', () => {
  it.each(SAMPLES)('parses without error: %s', (src) => {
    expect(parse(src).kind).not.toBe('ErrorExpr');
  });
});

// Narrowing helpers keep each assertion readable and fully typed.
const asBinary = (n: ExprNode): BinaryOpNode => n as BinaryOpNode;
const asUnary = (n: ExprNode): UnaryOpNode => n as UnaryOpNode;
const asTernary = (n: ExprNode): TernaryNode => n as TernaryNode;
const asRef = (n: ExprNode): ReferenceNode => n as ReferenceNode;
const asConst = (n: ExprNode): ConstantNode => n as ConstantNode;
const asFunc = (n: ExprNode): FunctionCallNode => n as FunctionCallNode;

describe('SA4E-233 parseExpression — numeric literal disambiguation', () => {
  it('INT 26', () => {
    const a = asConst(parse('26'));
    expect(a.kind === 'Constant' && a.type === 'INTEGER' && a.value === 26).toBe(true);
  });
  it('DOUBLE 1.5', () => {
    const a = asConst(parse('1.5'));
    expect(a.kind === 'Constant' && a.type === 'DOUBLE' && a.value === 1.5).toBe(true);
  });
  it('leading-dot double .5', () => {
    const a = asBinary(parse('.5 + 1'));
    expect(a.kind === 'BinaryOp' && asConst(a.left).type === 'DOUBLE').toBe(true);
  });
  it('LONG 100L', () => {
    const a = asConst(parse('100L'));
    expect(a.kind === 'Constant' && a.type === 'LONG').toBe(true);
  });
  it('exponent 1e3', () => {
    const a = asConst(parse('1e3'));
    expect(a.kind === 'Constant' && a.type === 'DOUBLE').toBe(true);
  });
});

describe('SA4E-233 parseExpression — reference vs double disambiguation', () => {
  it('relative .Employee', () => {
    const a = asRef(parse('.Employee'));
    expect(a.kind === 'Reference' && a.scope === 'relative' && a.segments[0].name === 'Employee').toBe(true);
  });
  it('three segments .a.b.c', () => {
    expect(asRef(parse('.a.b.c')).segments.length).toBe(3);
  });
});

describe('SA4E-233 parseExpression — operator precedence', () => {
  it('1 + 2*3 => +(1, *(2,3))', () => {
    const a = asBinary(parse('1 + 2 * 3'));
    expect(a.op === '+' && asBinary(a.right).op === '*').toBe(true);
  });
  it('and of two relationals', () => {
    const a = asBinary(parse('a > 1 && b < 2'));
    expect(a.op === '&&' && asBinary(a.left).op === '>' && asBinary(a.right).op === '<').toBe(true);
  });
  it('|| of two &&', () => {
    const a = asBinary(parse('a && b || c && d'));
    expect(a.op === '||' && asBinary(a.left).op === '&&' && asBinary(a.right).op === '&&').toBe(true);
  });
  it('ternary right-assoc', () => {
    const a = asTernary(parse('a ? b : c ? d : e'));
    expect(a.kind === 'Ternary' && a.whenFalse.kind === 'Ternary').toBe(true);
  });
  it('unary not', () => {
    const a = asUnary(parse('!.flag'));
    expect(a.kind === 'UnaryOp' && a.op === '!').toBe(true);
  });
  it('unary minus binds tighter than +', () => {
    const a = asBinary(parse('-.x + 1'));
    expect(a.op === '+' && a.left.kind === 'UnaryOp').toBe(true);
  });
  it('unary .NOT. binds tighter than comparison (Java precedence)', () => {
    const a = asBinary(parse('.NOT. .Amount > 5'));
    expect(a.op === '>' && a.left.kind === 'UnaryOp').toBe(true);
  });
  it('.AND./.OR. Pega keywords map to &&/||', () => {
    const a = asBinary(parse('.a .AND. .b .OR. .c'));
    expect(a.op === '||' && asBinary(a.left).op === '&&').toBe(true);
  });
});

describe('SA4E-233 parseExpression — function forms', () => {
  it('@foo()', () => {
    const a = asFunc(parse('@foo()'));
    expect(a.kind === 'FunctionCall' && a.library === null && a.ruleset === null && a.args.length === 0).toBe(true);
  });
  it('@Lib.foo(1)', () => {
    const a = asFunc(parse('@Lib.foo(1)'));
    expect(a.library === 'Lib' && a.name === 'foo' && a.args.length === 1).toBe(true);
  });
  it('@(RS-A:Lib).foo(.x, 2)', () => {
    const a = asFunc(parse('@(RS-A:Lib).foo(.x, 2)'));
    expect(a.ruleset === 'RS-A' && a.library === 'Lib' && a.args.length === 2).toBe(true);
  });
});

describe('SA4E-233 parseExpression — subscripts', () => {
  it('index subscript', () => {
    expect(asRef(parse('.list(1)')).segments[0].subscript?.subType).toBe('index');
  });
  it('expr subscript', () => {
    expect(asRef(parse('.list(.i + 1)')).segments[0].subscript?.subType).toBe('expr');
  });
  it('append subscript', () => {
    expect(asRef(parse('.list()')).segments[0].subscript?.subType).toBe('append');
  });
  it('symbolic subscript', () => {
    expect(asRef(parse('.g(<APPEND>)')).segments[0].subscript?.subType).toBe('symbolic');
  });
});

describe('SA4E-233 parseExpression — data page + legacy + placeholders', () => {
  it('paramPage ref', () => {
    const a = asRef(parse('D_Page[ID:.x].pxResults'));
    expect(a.scope === 'paramPage' && a.pageParams?.[0].key === 'ID' && a.segments[0].name === 'pxResults').toBe(true);
  });
  it('unary = prefix (legacy when)', () => {
    const a = asUnary(parse('= (@(Pega-RULES:ExpressionEvaluators).compareTwoValues(.Employee.Salary, ">", 0))'));
    expect(a.kind === 'UnaryOp' && a.op === '=' && a.operand.kind === 'FunctionCall').toBe(true);
  });
  it('placeholder args', () => {
    const a = asFunc(parse('@(Pega-RULES:ExpressionEvaluators).compareTwoValues({lValue}, "{comparator}", {rValue})'));
    expect(a.kind === 'FunctionCall' && a.args[0].kind === 'Placeholder' && (a.args[0] as { name: string }).name === 'lValue').toBe(true);
  });
  it('bare placeholder', () => {
    const a = parse('{lValue}');
    expect(a.kind === 'Placeholder' && (a as { name: string }).name === 'lValue').toBe(true);
  });
});

describe('SA4E-233 parseExpression — round-trip stability', () => {
  const roundTrip = [
    '.Employee.Salary/26',
    '@(Pega-RULES:ExpressionEvaluators).compareTwoValues(.Remote, "=", false)',
    'a && b || c',
  ];
  it.each(roundTrip)('parse→render→parse is stable: %s', (src) => {
    const once = exprToString(parse(src));
    const twice = exprToString(parse(once));
    expect(once).toBe(twice);
  });
});

/**
 * SA4E-445 worker review (tab `72549e68`) — string escape decoding.
 * The grammar's ESC rule (`\\( ["'\\bfnrt] | uXXXX )`) means the raw lexeme
 * carries backslashes; the runtime VALUE must be the decoded text. `unquote`
 * used to strip only the quotes, leaving `\n` as a literal backslash-n.
 */
describe('SA4E-233 parseExpression — string escape decoding', () => {
  /** The decoded runtime value of a STRING/CHAR literal. */
  const valueOf = (src: string): unknown => asConst(parse(src)).value;

  it('decoder: \\n becomes a real newline (not a literal backslash-n)', () => {
    expect(valueOf('"a\\nb"')).toBe('a\nb');
  });
  it('decoder: \\" keeps the quote without the backslash', () => {
    expect(valueOf('"say \\"hi\\" now"')).toBe('say "hi" now');
  });
  it('decoder: \\\\ collapses to one backslash', () => {
    expect(valueOf('"a\\\\b"')).toBe('a\\b');
  });
  it('decoder: \\uXXXX decodes the code point', () => {
    expect(valueOf('"\\u0041\\u0042"')).toBe('AB');
  });
  it('decoder: \\t and \\r decode to their control characters', () => {
    expect(valueOf('"x\\ty"')).toBe('x\ty');
    expect(valueOf('"x\\ry"')).toBe('x\ry');
  });
  it('CHAR literal decodes too', () => {
    expect(valueOf("'\\n'")).toBe('\n');
  });
  it('plain strings are untouched', () => {
    expect(valueOf('"hello world"')).toBe('hello world');
  });
  it('raw lexeme is preserved alongside the decoded value', () => {
    const c = asConst(parse('"a\\nb"'));
    expect(c.raw).toBe('"a\\nb"');
  });
});
