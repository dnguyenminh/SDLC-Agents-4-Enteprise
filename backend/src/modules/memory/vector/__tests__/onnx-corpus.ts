/**
 * The ONNX corpus builder of the SA4E-467 ANN integration suite.
 *
 * The corpus MUST live in ONE vector space (TDD §9.3 G-1 … G-4): every
 * vector is produced by the REAL ONNX backend (never random noise, never the
 * hash backend). The 12,000 rows are 12,000 DISTINCT texts — a corpus of
 * near-duplicates would make the top-10 ambiguous and the recall metric
 * meaningless (the exact scan and the ANN would break the ties differently).
 *
 * The generated vectors are CACHED on disk: the ONNX inference of 12,200
 * texts takes ~90 s, and the cache key carries the model id, the corpus size
 * and the query count so a change invalidates it.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OnnxEmbeddingBackend } from '../../../../engine/parsers/embedding/OnnxEmbeddingBackend.js';
import pino from 'pino';

const logger = pino({ name: 'sa4e-467-corpus' });

/** The active ONNX model id (TDD §4.6.3). */
export const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/** The number of corpus rows (TDD §9.3 — the benchmark needs >= 10,000 rows). */
export const CORPUS_SIZE = 12000;

/** The number of held-out queries. */
export const QUERY_COUNT = 200;

/** The embedding dimensionality. */
export const DIMENSIONS = 384;

/** The cache magic — a change of the format invalidates the cache. */
const CACHE_MAGIC = 'S467C2';

/** The fixed header size of the cache file (the JSON header + its padding). */
const CACHE_HEADER_SIZE = 256;

/** The real ONNX backend (cache-first — no network on a cache hit). */
export function createBackend(): OnnxEmbeddingBackend {
  return new OnnxEmbeddingBackend({
    modelId: MODEL,
    cacheDir: path.resolve(process.cwd(), '.code-intel/models-cache'),
    quantized: true,
    logger,
  });
}

/** The vocabulary of the synthetic corpus (realistic engineering text). */
const VOCAB = [
  'migration', 'embedding', 'vector', 'index', 'postgres', 'rollback', 'schema', 'column',
  'transaction', 'advisory', 'lock', 'benchmark', 'recall', 'latency', 'provenance', 'hash',
  'ontology', 'pipeline', 'ingestion', 'retrieval', 'semantic', 'search', 'ranking', 'chunk',
  'tokenizer', 'onnx', 'dimension', 'cosine', 'similarity', 'quarantine', 'reindex', 'drain',
  'task', 'queue', 'dead', 'letter', 'retry', 'backoff', 'guard', 'allowlist', 'backup',
  'restore', 'idempotent', 'analyse', 'planner', 'sequential', 'scan', 'knn', 'graph', 'hnsw',
  'ivfflat', 'operator', 'class', 'storage', 'bytea', 'blob', 'literal', 'precision', 'drift',
];

/** A deterministic PRNG (mulberry32) — the corpus must be reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One deterministic synthetic entry (realistic text — never random noise). */
export function syntheticEntry(index: number, rand: () => number): { summary: string; content: string } {
  const pick = (): string => VOCAB[Math.floor(rand() * VOCAB.length)];
  const subject = pick();
  const object = pick();
  const verb = pick();
  const summary = `BENCHMARK ${index} — ${subject} ${verb} ${object}`;
  const content = Array.from({ length: 24 }, () =>
    `${pick()} ${pick()} ${pick()}`).join(' ');
  return { summary, content };
}

/** The corpus + the queries of the ANN suite. */
export interface OnnxCorpus {
  /** The 12,000 corpus vectors. */
  corpus: Float32Array[];
  /** The 200 held-out query vectors. */
  queries: Float32Array[];
}

/** The cache path of the corpus (the temp dir by default). */
export function corpusCachePath(): string {
  return process.env.KB_VECTOR_CORPUS_CACHE
    ?? path.join(os.tmpdir(), `sa4e-467-onnx-corpus-${MODEL.replace(/[^a-z0-9]+/gi, '-')}-${CORPUS_SIZE}-${QUERY_COUNT}.bin`);
}

/** Generate the embeddings with a bounded concurrency. */
async function embedAll(
  backend: OnnxEmbeddingBackend,
  texts: readonly string[],
  concurrency = 16,
): Promise<Float32Array[]> {
  const out: Float32Array[] = new Array(texts.length);
  for (let i = 0; i < texts.length; i += concurrency) {
    const slice = texts.slice(i, i + concurrency);
    const vectors = await Promise.all(slice.map((t) => backend.generate(t)));
    for (let j = 0; j < vectors.length; j++) {
      out[i + j] = Float32Array.from(vectors[j]);
    }
  }
  return out;
}

/** Build the corpus with the REAL ONNX backend (cached on disk). */
export async function buildOnnxCorpus(): Promise<OnnxCorpus> {
  const cache = corpusCachePath();
  const cached = readCache(cache);
  if (cached) {
    logger.info({ cache, corpus: cached.corpus.length }, '[SA4E-467] the ONNX corpus cache was reused');
    return cached;
  }
  const backend = createBackend();
  const rand = mulberry32(20261216);
  const corpusTexts: string[] = [];
  for (let i = 0; i < CORPUS_SIZE; i++) {
    const entry = syntheticEntry(i, rand);
    corpusTexts.push(`${entry.summary} ${entry.content}`);
  }
  const queryRand = mulberry32(20261216 + 991);
  const queryTexts: string[] = [];
  for (let i = 0; i < QUERY_COUNT; i++) {
    const entry = syntheticEntry(1_000_000 + i, queryRand);
    queryTexts.push(`${entry.summary} ${entry.content}`);
  }
  const corpus = await embedAll(backend, corpusTexts);
  const queries = await embedAll(backend, queryTexts);
  writeCache(cache, corpus, queries);
  return { corpus, queries };
}

/** Read the cached corpus (null when the cache is absent or stale). */
function readCache(file: string): OnnxCorpus | null {
  try {
    const raw = fs.readFileSync(file);
    const magic = raw.subarray(0, 6).toString('utf8');
    if (magic !== CACHE_MAGIC) return null;
    const header = JSON.parse(
      raw.subarray(6, 6 + CACHE_HEADER_SIZE).toString('utf8').trim());
    if (header.model !== MODEL || header.corpus !== CORPUS_SIZE || header.queries !== QUERY_COUNT) {
      return null;
    }
    const stride = DIMENSIONS * 4;
    const offset = 6 + CACHE_HEADER_SIZE;
    const all: Float32Array[] = [];
    for (let i = 0; i < header.corpus + header.queries; i++) {
      const at = offset + i * stride;
      const values = new Float32Array(DIMENSIONS);
      Buffer.from(values.buffer).set(raw.subarray(at, at + stride));
      all.push(values);
    }
    return { corpus: all.slice(0, CORPUS_SIZE), queries: all.slice(CORPUS_SIZE) };
  } catch {
    return null;
  }
}

/** Write the corpus cache (the header + the float32 payload). */
function writeCache(file: string, corpus: Float32Array[], queries: Float32Array[]): void {
  try {
    const header = Buffer.alloc(CACHE_HEADER_SIZE);
    // The tail is padded with SPACES — a NUL byte would break the JSON parse.
    header.fill(0x20, 0, CACHE_HEADER_SIZE);
    const json = JSON.stringify({ model: MODEL, corpus: corpus.length, queries: queries.length });
    header.write(json, 0, CACHE_HEADER_SIZE - 2, 'utf8');
    const payload = Buffer.alloc((corpus.length + queries.length) * DIMENSIONS * 4);
    corpus.concat(queries).forEach((v, i) => {
      Buffer.from(v.buffer, v.byteOffset, v.length).copy(payload, i * DIMENSIONS * 4);
    });
    fs.writeFileSync(file, Buffer.concat([Buffer.from(CACHE_MAGIC, 'utf8'), header, payload]));
    logger.info({ cache: file }, '[SA4E-467] the ONNX corpus cache was written');
  } catch (err) {
    logger.warn({ err }, '[SA4E-467] the ONNX corpus cache could not be written');
  }
}

/** The pgvector text literal of a vector (9 significant digits — exact float32). */
export function toLiteral(vector: Float32Array): string {
  return `[${Array.from(vector, (v) => v.toPrecision(9)).join(',')}]`;
}

/** The float32 bytes of a vector (the `vector` bytea column). */
export function toBytes(vector: Float32Array): Buffer {
  const bytes = Buffer.alloc(vector.length * 4);
  new Float32Array(bytes.buffer, bytes.byteOffset, vector.length).set(vector);
  return bytes;
}
