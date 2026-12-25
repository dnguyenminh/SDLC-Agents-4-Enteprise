/**
 * SA4E-473 — MultimodalIngestService: turns one binary/diagram file into TEXT + provenance for the
 * governed ingest (BR-G1..G9). Size/type guards run before any convert call; every refusal is explicit
 * and creates 0 entries. The text then flows through masking, injection scan, trust tier, quarantine
 * and chunking of SA4E-463/460 (no bypass path lives here).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { sha256Hex } from '../../chunking/ChunkMetadata.js';
import { MULTIMODAL_MEDIA_TYPES, DRAWIO_EXT } from '../FormatClassifier.js';
import { describeDrawio } from './DrawioDescriber.js';
import { OcrVlmExtractor } from './OcrVlmExtractor.js';
import type { ConvertToolResolver } from '../ConvertToolResolver.js';
import type { VlmClient } from './vlm.js';
import type { PdfRasterizer } from '../PdfRasterizer.js';
import type { MultimodalLimits, MultimodalResult, MultimodalFailure } from './models/MultimodalTypes.js';

/** One file to extract: on disk (`filePath`) and/or the bytes the caller sent (`bytes`). */
export interface MultimodalInput {
  /** The path as the caller named it (source of the entry). */
  sourcePath: string;
  ext: string;
  /** The resolved path when the file exists on disk. */
  diskPath?: string;
  /** Bytes sent inline (content_base64); win over the disk file. */
  bytes?: Buffer;
}

const fail = (status: MultimodalFailure['status'], reason: string): MultimodalFailure => ({ ok: false, status, reason });

export class MultimodalIngestService {
  private readonly extractor: OcrVlmExtractor;

  constructor(resolver: ConvertToolResolver | undefined, vlm: VlmClient | undefined, private readonly limits: MultimodalLimits, rasterizer?: PdfRasterizer) {
    this.extractor = new OcrVlmExtractor(resolver, vlm, rasterizer);
  }

  /** Extract the text + provenance, or an explicit refusal. */
  async prepare(input: MultimodalInput): Promise<MultimodalResult & { convertReason?: string }> {
    const mediaType = MULTIMODAL_MEDIA_TYPES[input.ext];
    if (!mediaType) return fail('UNSUPPORTED_TYPE', `unsupported file type "${input.ext || '(none)'}"`);
    const size = input.bytes?.length ?? this.diskSize(input.diskPath);
    if (size === null) return fail('FILE_NOT_FOUND', 'file not found');
    if (size > this.limits.maxBytes) return fail('FILE_TOO_LARGE', `file is ${size} bytes; the limit is ${this.limits.maxBytes} bytes`);
    const out = input.ext === DRAWIO_EXT ? await this.describeDiagram(input) : await this.extractBinary(input, mediaType);
    if (!out.ok) return out;
    return { ok: true, text: out.text, provenance: {
      source: input.sourcePath, mediaType, extractionMethod: out.method, fetchedAt: new Date().toISOString(),
      contentHash: sha256Hex(out.text), ...(out.tool ? { tool: out.tool } : {}),
    } };
  }

  /** The size of the file on disk, null when absent. */
  private diskSize(diskPath?: string): number | null {
    if (!diskPath || !fs.existsSync(diskPath)) return null;
    return fs.statSync(diskPath).size;
  }

  /** `.drawio`: XML only, no model. */
  private async describeDiagram(input: MultimodalInput): Promise<{ ok: true; text: string; method: 'drawio-xml'; tool?: string } | MultimodalFailure> {
    const xml = input.bytes ? input.bytes.toString('utf8') : await fs.promises.readFile(input.diskPath!, 'utf8');
    try {
      return { ok: true, text: describeDrawio(xml), method: 'drawio-xml' };
    } catch (err) {
      return fail('INVALID_DRAWIO', `not a readable draw.io diagram: ${(err as Error).message}`);
    }
  }

  /** OCR/convert (+VLM) over a file; inline bytes are staged in a private temp file for the tool. */
  private async extractBinary(input: MultimodalInput, mediaType: string) {
    const staged = input.bytes ? await stageBytes(input.bytes, input.ext) : null;
    try {
      const res = await this.extractor.extract({ filePath: staged?.file ?? input.diskPath!, ext: input.ext, mediaType }, this.limits);
      return res.ok ? res : { ...fail(res.status, res.reason), convertReason: res.convertReason };
    } finally {
      if (staged) await fs.promises.rm(staged.dir, { recursive: true, force: true });
    }
  }
}

/** Write inline bytes to a private temp dir (0700); the caller removes it. */
async function stageBytes(bytes: Buffer, ext: string): Promise<{ dir: string; file: string }> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kb-multimodal-'));
  const file = path.join(dir, `upload${ext}`);
  await fs.promises.writeFile(file, bytes, { mode: 0o600 });
  return { dir, file };
}
