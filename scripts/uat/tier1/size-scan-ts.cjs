// SA4E-445 — Size gate: đo bằng AST TypeScript cho .ts/.tsx/.js/.mjs/.cjs.
// `typescript` resolve từ node_modules CỦA REPO ROOT (KHÔNG theo process.cwd())
// ⇒ chạy được từ mọi cwd.
const path = require('node:path');
const { REPO_ROOT } = require('./repo-paths.cjs');

/** TypeScript compiler resolve từ repo root (không phụ thuộc cwd). */
const ts = require(path.join(REPO_ROOT, 'node_modules', 'typescript'));

/** Số dòng "logical SLOC" của thân hàm (khớp chuẩn repo: đo giữa `{` và `}`). */
function bodyLinesOf(sf, node) {
  if (!node.body) return undefined;
  const start = sf.getLineAndCharacterOfPosition(node.body.getStart(sf)).line;
  const end = sf.getLineAndCharacterOfPosition(node.body.getEnd()).line;
  return ts.isBlock(node.body) ? end - start - 1 : end - start + 1;
}

/** Callback của `describe(...)` được miễn (quy ước sẵn có của size gate). */
function isDescribeCallback(node) {
  const call = node.parent;
  if (!call || !ts.isCallExpression(call) || !call.arguments.includes(node)) return false;
  const callee = call.expression.getText().replace(/\.(skip|only|each\(.*\))$/, '');
  return callee === 'describe';
}

/** Tên hàm (fallback `<anonymous>`). */
function nameOf(node) {
  const n = node.name;
  if (n) return n.getText();
  const p = node.parent;
  if (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p)) return p.name.getText();
  return '<anonymous>';
}

/** ScriptKind theo extension (JS cho .js/.mjs/.cjs). */
function scriptKindOf(file) {
  return /\.(js|mjs|cjs|jsx)$/i.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/**
 * Đo 1 file JS/TS.
 * @returns {{lines:number, long:string[]}} lines = tổng số dòng, long = hàm > 20 dòng.
 */
function measureJs(file, text) {
  const lines = text.split(/\r?\n/).length;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKindOf(file));
  const long = [];
  const visit = (node) => {
    if (ts.isFunctionLike(node) && node.body) {
      const bl = bodyLinesOf(sf, node);
      if (bl !== undefined && bl > 20 && !isDescribeCallback(node)) {
        long.push(`${nameOf(node)}@${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} (${bl} lines)`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { lines, long };
}

module.exports = { ts, measureJs };
