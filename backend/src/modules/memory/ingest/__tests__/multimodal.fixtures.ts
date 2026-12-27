/**
 * SA4E-473/478 shared test fixtures: an in-memory SQLite KB with the full chunk/quarantine schema, a
 * workspace dir, scriptable convert gateways (fake + REAL tesseract/pdftoppm through structured argv) and
 * helpers to read what an ingest left behind.
 */
import { execFile, execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';
import { MemoryEngine } from '../../engine/core.js';
import { makeHybridDb } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import type { OrchestrationGateway, ToolDescriptor } from '../OrchestrationGateway.js';
import { EmbeddingService } from '../../../../engine/parsers/embedding/EmbeddingService.js';
import { EMBEDDING_DIMENSIONS } from '../../../../engine/parsers/embedding/EmbeddingBackend.js';
import { DEFAULT_ACTIVE_MODEL } from '../../vector/provenance.js';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';

const run = promisify(execFile);
export const FIXTURES = path.join(__dirname, 'fixtures');
export const REPO_ROOT = path.resolve(__dirname, '../../../../../..');

/** A KB + workspace for one test. */
export interface IngestEnv { db: SqliteAdapter; engine: MemoryEngine; ws: string; close(): Promise<void> }

/** Fresh in-memory KB (MEMORY_SCHEMA + chunk migrations) over a temp workspace. */
export async function makeIngestEnv(): Promise<IngestEnv> {
  const db = await makeHybridDb();
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-ingest-'));
  return { db, engine: new MemoryEngine(db), ws, close: async () => { await db.disconnect(); fs.rmSync(ws, { recursive: true, force: true }); } };
}

/** Copy a fixture into the workspace and return its path. */
export function stage(env: IngestEnv, fixture: string, as = fixture): string {
  const dest = path.join(env.ws, as);
  fs.copyFileSync(path.join(FIXTURES, fixture), dest);
  return dest;
}

/** A convert gateway answering with scripted markdown; records every call (argv-style args objects). */
export class FakeConvertGateway implements OrchestrationGateway {
  readonly calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
  constructor(private readonly answer: (args: Record<string, unknown>) => Promise<string> | string, private readonly available = true) {}
  async findTools(): Promise<ToolDescriptor[]> {
    return this.available ? [{ name: 'liteparse_convert', description: 'convert ocr pdf image docx pptx xlsx to markdown' }] : [];
  }
  async executeDynamicTool(tool: string, args: Record<string, unknown>): Promise<string> {
    this.calls.push({ tool, args });
    return this.answer(args);
  }
}

/** Are the real OCR binaries installed (tesseract + pdftoppm)? */
export function realOcrAvailable(): boolean {
  try {
    execFileSync('tesseract', ['--version'], { stdio: 'ignore' });
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return true;
  } catch { return false; }
}

/** A REAL OCR tool: png → tesseract, pdf → pdftoppm → tesseract. Structured argv only (no shell). */
export class TesseractGateway extends FakeConvertGateway {
  constructor() { super((args) => ocr(String(args.path))); }
}

async function ocr(file: string): Promise<string> {
  const lang = process.env.OCR_LANG ?? 'vie';
  if (!file.toLowerCase().endsWith('.pdf')) return (await run('tesseract', [file, 'stdout', '-l', lang])).stdout;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-pdf-'));
  try {
    await run('pdftoppm', ['-r', '150', '-png', file, path.join(dir, 'page')]);
    const pages = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
    const texts = await Promise.all(pages.map(async (p) => (await run('tesseract', [path.join(dir, p), 'stdout', '-l', lang])).stdout));
    return texts.join('\n');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** The entry rows of a source. */
export const entriesOf = (db: SqliteAdapter, source: string) =>
  db.allAsync<Record<string, any>>('SELECT * FROM knowledge_entries WHERE source = ?', [source]);

/** The stored provenance of the (single) entry of a source. */
export async function provenanceOf(db: SqliteAdapter, source: string): Promise<Record<string, string> | null> {
  const rows = await entriesOf(db, source);
  const map = rows[0]?.structured_map ? JSON.parse(rows[0].structured_map) : null;
  return map?.provenance ?? null;
}

/** Count rows of a table (optionally filtered). */
export async function count(db: SqliteAdapter, table: string, where = '1=1', params: unknown[] = []): Promise<number> {
  const r = await db.getAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params);
  return Number(r?.n ?? 0);
}

/** A deterministic 384-d embedding in the ACTIVE model space (no ONNX download in tests). */
export function installFakeEmbedding(): void {
  EmbeddingService.resetForTests();
  EmbeddingService.getInstance().setBackend({
    kind: 'onnx', modelId: DEFAULT_ACTIVE_MODEL,
    generate: async (text: string) => {
      const v = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => Math.sin(i + text.length) + 1.5);
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
      return v.map((x) => x / norm);
    },
  });
}
