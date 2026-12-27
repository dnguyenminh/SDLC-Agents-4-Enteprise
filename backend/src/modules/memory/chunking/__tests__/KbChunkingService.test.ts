/**
 * SA4E-460 — `KbChunkingService` (split-only, TDD §5.3 / AC1.2).
 *
 * The 4,000 characters / 512 tokens are the limits of ONE chunk AFTER the
 * split — the document is NEVER cut. The test proves that the chunks cover
 * the WHOLE source text (the only difference is the whitespace normalisation).
 */
import { describe, it, expect } from 'vitest';
import { KbChunkingService, KbChunkingError, KB_CHUNK_MAX_CHARS, KB_CHUNK_MAX_TOKENS } from '../KbChunkingService.js';
import { ActorResolver } from '../../security/ActorResolver.js';

const resolver = new ActorResolver();

/** The attribution of the chunks of one test. */
function context() {
  return {
    sourceFilePath: 'src/a.ts',
    type: 'DOCUMENT',
    tier: 'T1',
    scope: 'PROJECT',
    projectId: 'p1',
    actor: resolver.resolve('alice'),
    trustTier: 'trusted' as const,
  };
}

/** The text without any whitespace — the coverage is compared on it. */
function dense(text: string): string {
  return text.replace(/\s+/g, '');
}

describe('SA4E-460 — KbChunkingService', () => {
  it('UT-KCS-01: the chunks cover the WHOLE text (no content is lost)', async () => {
    const service = new KbChunkingService();
    const text = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
    const set = await service.split({ text, ...context() });
    expect(set.chunks.length).toBeGreaterThan(1);
    expect(dense(set.chunks.map((chunk) => chunk.body).join(' '))).toBe(dense(text));
  });

  it('UT-KCS-02: no chunk exceeds the character or the token ceiling', async () => {
    const service = new KbChunkingService();
    const text = 'x'.repeat(KB_CHUNK_MAX_CHARS * 3);
    const set = await service.split({ text, ...context() });
    for (const chunk of set.chunks) {
      expect(chunk.body.length).toBeLessThanOrEqual(KB_CHUNK_MAX_CHARS);
      expect(chunk.metadata.tokenCount).toBeGreaterThan(0);
      expect(chunk.metadata.tokenCount).toBeLessThanOrEqual(KB_CHUNK_MAX_TOKENS);
    }
  });

  it('UT-KCS-03: a token longer than the ceiling is FRAGMENTED (no character is dropped)', async () => {
    const service = new KbChunkingService();
    const unit = 'y'.repeat(KB_CHUNK_MAX_CHARS + 500);
    const set = await service.split({ text: unit, ...context() });
    expect(set.chunks.length).toBeGreaterThan(1);
    expect(dense(set.chunks.map((chunk) => chunk.body).join(''))).toBe(dense(unit));
  });

  it('UT-KCS-04: a failing token counter is KB_CHUNKING_FAILED (fail closed)', async () => {
    const service = new KbChunkingService({
      tokenCounter: () => { throw new Error('tokenizer down'); },
    });
    await expect(service.split({ text: 'a text', ...context() }))
      .rejects.toThrow(KbChunkingError);
    await expect(service.split({ text: 'a text', ...context() }))
      .rejects.toMatchObject({ code: 'KB_CHUNKING_FAILED' });
  });

  it('UT-KCS-05: the metadata carries the attribution + the hash of the body', async () => {
    const service = new KbChunkingService();
    const set = await service.split({ text: 'a body', ...context() });
    const metadata = set.chunks[0].metadata;
    expect(metadata.projectId).toBe('p1');
    expect(metadata.scope).toBe('PROJECT');
    expect(metadata.actor.actor).toBe('alice');
    expect(metadata.actor.actorSource).toBe('explicit');
    expect(metadata.trustTier).toBe('trusted');
    expect(metadata.masked).toBe(true);
    expect(metadata.contentHash).toHaveLength(64);
    expect(metadata.contentHash).toBe(
      (await import('crypto')).createHash('sha256').update(set.chunks[0].body).digest('hex'),
    );
  });
});
