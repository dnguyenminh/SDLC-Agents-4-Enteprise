/**
 * Verifies exact tool-name & underscore-substring boosting in MemoryToolSearchService
 * so `find_tools("read_code_block")` always ranks `read_code_block` first even when
 * another tool has higher raw cosine similarity.
 */
import { describe, expect, it, vi } from 'vitest';
import pino from 'pino';
import { MemoryToolSearchService } from '../MemoryToolSearchService.js';
import { EmbeddingService } from '../../../engine/parsers/embedding/EmbeddingService.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

function vecBuf(values: number[]): Buffer {
  return Buffer.from(new Float32Array(values).buffer);
}

describe('MemoryToolSearchService — exact-name & top-k ranking', () => {
  it('ranks exact tool name match #1 even when another tool has higher cosine score', async () => {
    vi.spyOn(EmbeddingService, 'getInstance').mockReturnValue({
      generateEmbedding: async () => [1, 0],
      cosineSimilarity: (_a: number[], b: number[]) => b[0] ?? 0,
    } as unknown as EmbeddingService);

    const adapter = {
      allAsync: async () => [
        {
          name: 'find_dead_code',
          description: 'Find dead code across codebase',
          schema_json: '{"type":"object","properties":{}}',
          vector: vecBuf([0.95, 0]),
          labels: 'find dead code',
        },
        {
          name: 'read_code_block',
          description: 'Read a line range from an indexed file',
          schema_json: '{"type":"object","properties":{"file_path":{"type":"string"}}}',
          vector: vecBuf([0.1, 0]),
          labels: 'read code block file',
        },
        {
          name: 'code_search',
          description: 'Search symbols',
          schema_json: '{"type":"object","properties":{}}',
          vector: vecBuf([0.5, 0]),
          labels: 'code search',
        },
      ],
    } as unknown as DatabaseAdapter;

    const svc = new MemoryToolSearchService(adapter, pino({ level: 'silent' }));
    const results = await svc.search('read_code_block', 2);

    expect(results).toHaveLength(2);
    expect(results[0].name).toBe('read_code_block');
    expect(results[0].score).toBeGreaterThan(results[1].score);
    vi.restoreAllMocks();
  });

  it('boosts underscore substring matches above unrelated vector hits', async () => {
    vi.spyOn(EmbeddingService, 'getInstance').mockReturnValue({
      generateEmbedding: async () => [1, 0],
      cosineSimilarity: (_a: number[], b: number[]) => b[0] ?? 0,
    } as unknown as EmbeddingService);

    const adapter = {
      allAsync: async () => [
        {
          name: 'unrelated_tool',
          description: 'Something else',
          schema_json: '{}',
          vector: vecBuf([0.6, 0]),
          labels: 'other',
        },
        {
          name: 'my_jira_get_issue',
          description: 'Fetch ticket',
          schema_json: '{}',
          vector: vecBuf([0.2, 0]),
          labels: 'ticket',
        },
      ],
    } as unknown as DatabaseAdapter;

    const svc = new MemoryToolSearchService(adapter, pino({ level: 'silent' }));
    const results = await svc.search('jira_get', 2);

    expect(results[0].name).toBe('my_jira_get_issue');
    vi.restoreAllMocks();
  });
});
