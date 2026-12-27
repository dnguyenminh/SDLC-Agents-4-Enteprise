/**
 * AstBodyChunkSource — the AST bodies of a code source (TDD §5.3).
 *
 * `BodyExtractor` is the PRODUCTION caller of the shipped chunking primitives:
 * the eligible symbol bodies of a supported code file are sent to the
 * `Chunker`. Markdown / plain text goes directly to the chunker and the
 * ABSENCE of a code AST is NOT an error — the caller receives the text.
 *
 * The body is NEVER truncated: the extractor is built without a token limit
 * and the CHUNKER splits the body (split-only, TDD §7.7).
 */
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import type { Tree } from 'web-tree-sitter';
import { BodyExtractor } from '../../../engine/parsers/embedding/body-extractor.js';
import { GrammarRegistry, loadGrammarConfig } from '../../../engine/parsers/grammar-registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** The body limit that NEVER truncates — the chunker splits, it never cuts. */
const NO_TRUNCATION_LIMIT = Number.MAX_SAFE_INTEGER;

/** The provider of a tree-sitter tree — the grammar registry in production. */
export interface ChunkTreeProvider {
  /** The tree of a source — `null` when the language has no grammar. */
  parseTree(filePath: string, source: string): Promise<Tree | null>;
}

export class AstBodyChunkSource {
  constructor(
    private readonly trees: ChunkTreeProvider,
    private readonly extractor = new BodyExtractor(3, NO_TRUNCATION_LIMIT),
  ) {}

  /** The bodies of a source — the whole text when there is no AST. */
  async extract(text: string, filePath: string): Promise<string[]> {
    const tree = await this.trees.parseTree(filePath, text);
    if (!tree) return [text];
    const bodies = this.extractor.extractAllBodies(tree, text, filePath);
    return bodies.length > 0 ? bodies.map((body) => body.bodyText) : [text];
  }
}

/** The production tree provider — the shipped grammar registry. */
export class GrammarRegistryTreeProvider implements ChunkTreeProvider {
  constructor(private readonly registry: GrammarRegistry) {}

  async parseTree(filePath: string, source: string): Promise<Tree | null> {
    const parser = await this.registry.getTreeSitterParser(filePath);
    if (!parser) return null;
    try {
      return parser.parse(source) as unknown as Tree;
    } catch {
      return null;
    }
  }
}

/** The provider that never has an AST — the text goes to the chunker as-is. */
export class NoTreeProvider implements ChunkTreeProvider {
  async parseTree(): Promise<Tree | null> {
    return null;
  }
}

let shared: ChunkTreeProvider | null = null;

/** The process-wide tree provider — the grammar registry is built lazily. */
export function getChunkTreeProvider(): ChunkTreeProvider {
  if (!shared) shared = createTreeProvider();
  return shared;
}

/** Build the tree provider — the grammar registry when the config exists. */
function createTreeProvider(): ChunkTreeProvider {
  const configPath = [
    path.resolve(__dirname, '../../../engine/parsers/grammar-config.json'),
    path.resolve(__dirname, '../../../src/engine/parsers/grammar-config.json'),
  ].find((candidate) => fs.existsSync(candidate));
  if (!configPath) return new NoTreeProvider();
  try {
    return new GrammarRegistryTreeProvider(new GrammarRegistry(loadGrammarConfig(configPath)));
  } catch {
    return new NoTreeProvider();
  }
}
