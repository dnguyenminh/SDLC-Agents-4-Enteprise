/**
 * SA4E-460 — `AstBodyChunkSource` (the production caller of `BodyExtractor`).
 *
 * A supported code file yields its eligible symbol bodies; markdown / plain
 * text goes directly to the chunker and the ABSENCE of a code AST is NOT an
 * error.
 */
import { describe, it, expect } from 'vitest';
import type { Tree } from 'web-tree-sitter';
import type { SyntaxNode } from '../../../../engine/parsers/types.js';
import { AstBodyChunkSource, NoTreeProvider } from '../AstBodyChunkSource.js';

/** A mock tree-sitter node — the shape the `BodyExtractor` walks. */
function buildNode(spec: { type: string; text: string; row: number; named?: unknown[] }, parent: SyntaxNode | null = null): SyntaxNode {
  const children: SyntaxNode[] = [];
  const node = {
    type: spec.type,
    text: spec.text,
    get startIndex() { return 0; },
    get endIndex() { return spec.text.length; },
    get startPosition() { return { row: spec.row, column: 0 }; },
    get endPosition() { return { row: spec.row, column: 0 }; },
    get parent() { return parent; },
    get childCount() { return children.length; },
    get namedChildCount() { return children.length; },
    child(i: number) { return children[i] ?? null; },
    namedChild(i: number) { return children[i] ?? null; },
  } as unknown as SyntaxNode;
  for (const child of spec.named ?? []) {
    children.push(buildNode(child as never, node));
  }
  return node;
}

/** A tree with one function declaration — the shape of a code file. */
function codeTree(source: string): Tree {
  const body = '{\n  const x = 1;\n  return x;\n}';
  const fn = buildNode({
    type: 'function_declaration', text: source, row: 0,
    named: [
      { type: 'identifier', text: 'doWork', row: 0 },
      { type: 'statement_block', text: body, row: 1 },
    ],
  });
  return { rootNode: buildNode({ type: 'program', text: source, row: 0, named: [fn] }) } as unknown as Tree;
}

describe('SA4E-460 — AstBodyChunkSource', () => {
  it('UT-ABS-01: a code file yields its eligible symbol bodies', async () => {
    const source = new AstBodyChunkSource({
      parseTree: async () => codeTree('function doWork() {\n  const x = 1;\n  return x;\n}'),
    });
    const bodies = await source.extract('function doWork() {\n  const x = 1;\n  return x;\n}', 'src/a.ts');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain('const x = 1;');
  });

  it('UT-ABS-02: markdown / plain text goes directly to the chunker', async () => {
    const source = new AstBodyChunkSource(new NoTreeProvider());
    const text = '# A heading\n\nA paragraph.';
    const bodies = await source.extract(text, 'docs/a.md');
    expect(bodies).toEqual([text]);
  });

  it('UT-ABS-03: the absence of a code AST is NOT an error', async () => {
    const source = new AstBodyChunkSource({ parseTree: async () => null });
    const bodies = await source.extract('plain text', 'notes.txt');
    expect(bodies).toEqual(['plain text']);
  });

  it('UT-ABS-04: a body is NEVER truncated (the chunker splits it)', async () => {
    const longBody = `{\n${'  const x = 1;\n'.repeat(2000)}}`;
    const source = new AstBodyChunkSource({
      parseTree: async () => codeTree(longBody),
    });
    const bodies = await source.extract(longBody, 'src/long.ts');
    expect(bodies[0].length).toBe(longBody.length);
  });
});
