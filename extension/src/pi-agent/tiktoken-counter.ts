/**
 * SA4E-422 — Real local subword tokenizer counter (pure JS, esbuild-safe).
 * Order: (1) `js-tiktoken` BPE (`o200k_base` / `cl100k_base`) via dynamic
 * `createRequire` if installed; (2) `@huggingface/tokenizers` pure-JS `Tokenizer`
 * from cached `tokenizer.json`. Never fakes a chars/N heuristic.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { Tokenizer } from '@huggingface/tokenizers';

export type TiktokenEncodingName = 'o200k_base' | 'cl100k_base';
export type LocalTokenizerBackend = 'js-tiktoken' | 'hf-tokenizers' | 'unavailable';

interface JsTiktokenEncoder { encode(text: string): number[]; }
interface JsTiktokenModule { getEncoding(name: TiktokenEncodingName): JsTiktokenEncoder; }

const O200K_MODEL_RE = /(?:^|[/:_-])(gpt-4o|gpt-5|o1|o3|o4)(?:$|[.\-_:0-9])/i;
const MODEL_SUBPATH = path.join('.code-intel', 'models-cache', 'Xenova', 'paraphrase-multilingual-MiniLM-L12-v2');

let resolvedBackend: LocalTokenizerBackend | null = null;
let jsTiktokenMod: JsTiktokenModule | null = null;
const jsEncoders = new Map<TiktokenEncodingName, JsTiktokenEncoder>();
let hfTokenizer: Tokenizer | null = null;

/** Selects `o200k_base` for GPT-4o/o1/o3/o4/GPT-5 and `cl100k_base` otherwise. */
export function selectTiktokenEncoding(modelId?: string): TiktokenEncodingName {
  return modelId && O200K_MODEL_RE.test(modelId) ? 'o200k_base' : 'cl100k_base';
}

function tryLoadJsTiktoken(): JsTiktokenModule | null {
  try {
    const anchor = typeof __filename === 'string' ? __filename : path.join(process.cwd(), 'package.json');
    const pkgName = 'js-tiktoken';
    const mod = createRequire(anchor)(pkgName) as Partial<JsTiktokenModule>;
    if (typeof mod?.getEncoding !== 'function') return null;
    jsEncoders.set('cl100k_base', mod.getEncoding('cl100k_base'));
    return mod as JsTiktokenModule;
  } catch {
    return null;
  }
}

function candidateTokenizerDirs(): string[] {
  const dirs: string[] = [];
  if (process.env.SA4E_TOKENIZER_DIR) dirs.push(process.env.SA4E_TOKENIZER_DIR);
  const cwd = process.cwd();
  dirs.push(path.join(cwd, MODEL_SUBPATH), path.join(cwd, '..', MODEL_SUBPATH), path.join(cwd, 'backend', MODEL_SUBPATH));
  if (typeof __dirname === 'string') {
    dirs.push(
      path.resolve(__dirname, '../..', MODEL_SUBPATH),
      path.resolve(__dirname, '../../..', MODEL_SUBPATH),
      path.resolve(__dirname, '../../../..', MODEL_SUBPATH),
    );
  }
  return dirs;
}

function tryLoadHfTokenizer(): Tokenizer | null {
  for (const dir of candidateTokenizerDirs()) {
    const tokPath = path.join(dir, 'tokenizer.json');
    const cfgPath = path.join(dir, 'tokenizer_config.json');
    if (!fs.existsSync(tokPath) || !fs.existsSync(cfgPath)) continue;
    try {
      const tokJson = JSON.parse(fs.readFileSync(tokPath, 'utf8')) as object;
      const cfgJson = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as object;
      return new Tokenizer(tokJson, cfgJson);
    } catch {
      continue;
    }
  }
  return null;
}

function ensureBackend(): LocalTokenizerBackend {
  if (resolvedBackend !== null) return resolvedBackend;
  jsTiktokenMod = tryLoadJsTiktoken();
  if (jsTiktokenMod) {
    resolvedBackend = 'js-tiktoken';
    return resolvedBackend;
  }
  hfTokenizer = tryLoadHfTokenizer();
  resolvedBackend = hfTokenizer ? 'hf-tokenizers' : 'unavailable';
  return resolvedBackend;
}

function getJsEncoder(encoding: TiktokenEncodingName): JsTiktokenEncoder {
  const cached = jsEncoders.get(encoding);
  if (cached) return cached;
  const created = jsTiktokenMod!.getEncoding(encoding);
  jsEncoders.set(encoding, created);
  return created;
}

/** Reports which real local tokenizer backend is active (lazy-loaded & cached). */
export function getLocalTokenizerBackend(): LocalTokenizerBackend {
  return ensureBackend();
}

/** True iff a real subword tokenizer (`js-tiktoken` or `@huggingface/tokenizers`) is ready. */
export function isTiktokenAvailable(): boolean {
  return ensureBackend() !== 'unavailable';
}

/** Counts tokens with the active real subword tokenizer. Throws if unavailable. */
export function countWithTiktoken(text: string, modelId?: string): number {
  if (!text) return 0;
  const backend = ensureBackend();
  if (backend === 'js-tiktoken') {
    return getJsEncoder(selectTiktokenEncoding(modelId)).encode(text).length;
  }
  if (backend === 'hf-tokenizers' && hfTokenizer) {
    return hfTokenizer.encode(text, { add_special_tokens: false }).ids.length;
  }
  throw new Error('LOCAL_TOKENIZER_UNAVAILABLE');
}
