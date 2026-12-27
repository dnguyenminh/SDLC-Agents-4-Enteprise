/**
 * SA4E-460 AC1.5 — the embedding availability is measured SEPARATELY from the
 * LLM health (TDD §11.2 AC1.5).
 *
 * AC1.5: "the LLM server is down ⇒ the KB still produces vectors". The
 * embedding backend runs IN-PROCESS (ONNX / hash) — it never depends on the
 * LLM server. These tests pin that separation down.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EmbeddingService } from '../../../engine/parsers/embedding/EmbeddingService.js';
import type { EmbeddingBackend } from '../../../engine/parsers/embedding/EmbeddingBackend.js';
import { getEmbeddingAvailability } from '../embedding/embedding-availability.js';
import { ChunkModelSpaceGuard } from '../vector/chunk/ChunkModelSpaceGuard.js';

const MEMORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The injected hash backend (the test seam of the EmbeddingService). */
const hashBackend: EmbeddingBackend = {
  kind: 'hash',
  modelId: 'hash-test-model',
  generate: async () => new Array(384).fill(0),
};

describe('SA4E-460 AC1.5 — the embedding availability', () => {
  beforeEach(() => {
    EmbeddingService.resetForTests();
  });

  it('AC1.5-UT-01: the availability reports the backend kind of the embedding service', () => {
    const availability = getEmbeddingAvailability();
    expect(availability.backend).toBe('onnx');
    expect(availability.onnx).toBe(true);
  });

  it('AC1.5-UT-02: the hash fallback is reported as a non-ONNX backend', () => {
    EmbeddingService.getInstance().setBackend(hashBackend);
    const availability = getEmbeddingAvailability();
    expect(availability.backend).toBe('hash');
    expect(availability.onnx).toBe(false);
  });

  it('AC1.5-UT-03: the availability is independent from the LLM health', () => {
    const availability = getEmbeddingAvailability();
    expect(availability.llm_independent).toBe(true);
    expect(availability.available).toBe(true);
  });

  it('AC1.5-UT-04: the availability module never imports the LLM', () => {
    const source = fs.readFileSync(path.join(MEMORY_ROOT, 'embedding', 'embedding-availability.ts'), 'utf-8');
    expect(source).not.toMatch(/from\s+'[^']*llm[^']*'/i);
    expect(source).not.toContain('LLMService');
    expect(source).not.toContain('probeLlm');
  });

  it('AC1.5-UT-05: the chunk model guard reports the same backend kind', () => {
    const guard = new ChunkModelSpaceGuard({} as never);
    expect(guard.backendKind()).toBe('onnx');
    EmbeddingService.getInstance().setBackend(hashBackend);
    expect(guard.backendKind()).toBe('hash');
  });
});
