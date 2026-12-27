/**
 * The static import-closure analyser of the H6 non-exposure proof.
 *
 * SA4E-460 / H6 (TDD §3.7): "QA must execute a source-level test proving there
 * is no production import/caller of `VectorSearchService` or a chunk-vector
 * search method".
 *
 * The analyser walks the RELATIVE import graph of the given entry files and
 * reports every forbidden symbol it finds — the absence of a vector read path
 * is proven from the source, never inferred from documentation.
 */
import fs from 'node:fs';
import path from 'node:path';

/** The relative-import specifiers of one source file. */
export function extractRelativeImports(source: string): string[] {
  const specifiers: string[] = [];
  const patterns = [/from\s+'(\.[^']+)'/g, /import\s+'(\.[^']+)'/g, /import\(\s*'(\.[^']+)'\s*\)/g];
  for (const pattern of patterns) {
    let match = pattern.exec(source);
    while (match) {
      specifiers.push(match[1]);
      match = pattern.exec(source);
    }
  }
  return specifiers;
}

/** Resolve a relative specifier to an existing file of the source tree. */
function resolveSpecifier(fromFile: string, specifier: string): string | null {
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    base.replace(/\.js$/, '.ts'),
    base.replace(/\.js$/, '.tsx'),
    base,
    path.join(base, 'index.ts'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** The transitive relative-import closure of the entry files. */
export function collectImportClosure(entryFiles: string[]): Map<string, string> {
  const closure = new Map<string, string>();
  const queue = [...entryFiles];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (closure.has(file)) continue;
    let source: string;
    try { source = fs.readFileSync(file, 'utf-8'); } catch { continue; }
    closure.set(file, source);
    for (const specifier of extractRelativeImports(source)) {
      const resolved = resolveSpecifier(file, specifier);
      if (resolved && !closure.has(resolved)) queue.push(resolved);
    }
  }
  return closure;
}

/** Strip the comments of a source file — a DOC comment is not a caller. */
export function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** Every occurrence of a forbidden symbol in the closure (comments excluded). */
export function findForbiddenSymbols(
  closure: Map<string, string>, symbols: string[],
): Array<{ file: string; symbol: string; line: number }> {
  const hits: Array<{ file: string; symbol: string; line: number }> = [];
  for (const [file, source] of closure) {
    const lines = stripComments(source).split(/\r?\n/);
    for (const symbol of symbols) {
      lines.forEach((line, index) => {
        if (line.includes(symbol)) hits.push({ file, symbol, line: index + 1 });
      });
    }
  }
  return hits;
}

/** The relative path of a file inside the backend root (stable output). */
export function relativeToBackend(file: string, backendRoot: string): string {
  return path.relative(backendRoot, file).split(path.sep).join('/');
}
