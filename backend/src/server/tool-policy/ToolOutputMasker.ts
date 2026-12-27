/**
 * Fail-closed recursive output masker for MCP tool responses (SA4E-483).
 *
 * Security mitigations implemented:
 * - SEC-483-02: In `'pii-secrets'`, PII uses ContentMasker (skips fenced code blocks)
 *   AND credentials are ALSO detected & redacted inside fenced code blocks.
 * - OI-01: In `'strict'`, BOTH PII and credentials are masked across ALL text
 *   including fenced code blocks with full `[REDACTED]`.
 * - SEC-483-05: Pre-normalization via bounded JSON round-trip (handles toJSON, Buffer,
 *   BigInt, cycles), explicit `content[i].text` traversal, depth <= 32, size <= 2 MB,
 *   cycle guard replacing duplicates with `[CIRCULAR]`, fail-closed `MaskingGateError`.
 */
import { PiiDetector } from '../../modules/memory/masking/detectors/PiiDetector.js';
import { CredentialDetector } from '../../modules/memory/masking/detectors/CredentialDetector.js';
import { ContentMasker } from '../../modules/memory/masking/maskers/ContentMasker.js';
import type { DetectionResult } from '../../modules/memory/masking/models/MaskingTypes.js';
import type { ToolOutputMasking } from './tool-policy-types.js';

export const MAX_MASK_DEPTH = 32;
export const MAX_MASK_BYTES = 2 * 1024 * 1024; // 2 MB

export class MaskingGateError extends Error {
  readonly code = 'MASKING_ERROR';
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'MaskingGateError';
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

const piiDetector = new PiiDetector();
const credDetector = new CredentialDetector();
const contentMasker = new ContentMasker();

const CODE_BLOCK_RE = /```[\s\S]*?```/g;

function mergeOverlaps(detections: DetectionResult[]): DetectionResult[] {
  const asc = [...detections].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: DetectionResult[] = [];
  for (const det of asc) {
    const last = out[out.length - 1];
    if (last && det.start < last.end) {
      if (det.end > last.end) out[out.length - 1] = { ...last, end: det.end };
      continue;
    }
    out.push({ ...det });
  }
  return out;
}

function replaceWithRedacted(text: string, detections: DetectionResult[]): string {
  if (detections.length === 0) return text;
  const merged = mergeOverlaps(detections).sort((a, b) => b.start - a.start);
  let out = text;
  for (const det of merged) {
    out = out.slice(0, det.start) + '[REDACTED]' + out.slice(det.end);
  }
  return out;
}

/** `'strict'`: redact ALL PII + credentials including inside fenced code blocks. */
export function maskStrictText(text: string): string {
  const detections = [...piiDetector.detect(text), ...credDetector.detect(text)];
  return replaceWithRedacted(text, detections);
}

/** `'pii-secrets'`: mask PII outside code blocks, AND credentials everywhere incl. code blocks (SEC-483-02). */
export function maskPiiSecretsText(text: string): string {
  const pii = piiDetector.detect(text);
  const credsOutside = credDetector.detect(text);
  let masked = contentMasker.applyMasking(text, [...pii, ...credsOutside], 'USER', 'INTERNAL', false);

  // SEC-483-02: scan inside fenced code blocks for credentials and redact them.
  masked = masked.replace(CODE_BLOCK_RE, (block) => {
    const innerCreds = credDetector.detect(block);
    return replaceWithRedacted(block, innerCreds);
  });
  return masked;
}

function maskStringLeaf(value: string, level: Exclude<ToolOutputMasking, 'none'>): string {
  // Handle JSON-encoded strings inside MCP content[i].text so escaped quotes don't break regexes.
  const trimmed = value.trim();
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      const parsed = JSON.parse(value);
      const masked = maskNode(parsed, level, new WeakSet(), 1);
      return JSON.stringify(masked);
    } catch {
      // Not valid JSON — fall through to text masking.
    }
  }
  return level === 'strict' ? maskStrictText(value) : maskPiiSecretsText(value);
}

function maskNode(
  node: unknown,
  level: Exclude<ToolOutputMasking, 'none'>,
  seen: WeakSet<object>,
  depth: number,
): unknown {
  if (depth > MAX_MASK_DEPTH) {
    throw new MaskingGateError(`Output nesting depth exceeded MAX_MASK_DEPTH (${MAX_MASK_DEPTH})`);
  }
  if (typeof node === 'string') return maskStringLeaf(node, level);
  if (node === null || typeof node !== 'object') return node;

  if (seen.has(node)) return '[CIRCULAR]';
  seen.add(node);

  if (Array.isArray(node)) {
    return node.map((item) => maskNode(item, level, seen, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    out[k] = maskNode(v, level, seen, depth + 1);
  }
  return out;
}

function normalizeAndCheckSize(payload: unknown): unknown {
  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch (err) {
    throw new MaskingGateError('Output could not be serialized for masking (fail-closed)', err);
  }
  if (serialized === undefined) return undefined;
  const bytes = Buffer.byteLength(serialized, 'utf8');
  if (bytes > MAX_MASK_BYTES) {
    throw new MaskingGateError(`Output size (${bytes} bytes) exceeded MAX_MASK_BYTES (${MAX_MASK_BYTES})`);
  }
  return JSON.parse(serialized);
}

/**
 * Apply configured output masking policy to an MCP tool payload.
 * Throws `MaskingGateError` (fail-closed -> HTTP 500 `MASKING_ERROR`) on any error.
 */
export function applyOutputMasking(payload: unknown, level: ToolOutputMasking): unknown {
  if (level === 'none' || payload === undefined || payload === null) return payload;
  try {
    const normalized = normalizeAndCheckSize(payload);
    if (normalized === undefined) return undefined;
    return maskNode(normalized, level, new WeakSet(), 0);
  } catch (err) {
    if (err instanceof MaskingGateError) throw err;
    throw new MaskingGateError('Output masking failed (fail-closed)', err);
  }
}
