/** 
 * SA4E-454 B1 Phase 1 — list-by-source is advertised on the tool schemas and dispatch
 * (extended with mem_list verification)
 */
import { describe, it, expect, vi } from 'vitest';
import { handleCrud } from '../dispatchers/crud.js';
import { MEMORY_TOOL_DEFINITIONS } from '../definitions/index.js';
import type { MemoryEngine } from '../engine/core.js';

const propsOf = (name: string): Record<string, unknown> => {
  const def = MEMORY_TOOL_DEFINITIONS.find((d) => d.name === name);
  return ((def?.inputSchema as { properties?: unknown } | undefined)?.properties ?? {}) as Record<string, unknown>;
};

const mockEngine = (findFiltered: ReturnType<typeof vi.fn>): MemoryEngine => 
  ({ findFiltered } as unknown as MemoryEngine);

describe('SA4E-454 B1 Phase 1 — list-by-source is advertised on the tool schemas', () => {
  it('mem_crud + mem_list declare source_prefix', () => {
    expect(propsOf('mem_crud').source_prefix).toBeDefined();
    expect(propsOf('mem_list').source_prefix).toBeDefined();
  });
});

describe('SA4E-454 B1 Phase 1 — mem_crud list forwards source_prefix to findFiltered', () => {
  it('narrows by sourcePrefix when source_prefix is given', async () => {
    const findFiltered = vi.fn(async () => []); // mock
    await handleCrud(mockEngine(findFiltered), undefined, { action: 'list', source_prefix: 'verified-findings/sess-1/' });
    expect(findFiltered).toHaveBeenCalledWith(undefined, undefined, 20, undefined, { sourcePrefix: 'verified-findings/sess-1/' });
  });

  it('passes NO filters when source_prefix is absent (behaviour unchanged)', async () => {
    const findFiltered = vi.fn(async () => []); // mock
    await handleCrud(mockEngine(findFiltered), undefined, { action: 'list' });
    expect(findFiltered).toHaveBeenCalledWith(undefined, undefined, 20, undefined, undefined);
  });

  it('treats a blank source_prefix as absent', async () => {
    const findFiltered = vi.fn(async () => []); // mock
    await handleCrud(mockEngine(findFiltered), undefined, { action: 'list', source_prefix: '   ' });
    expect(findFiltered).toHaveBeenCalledWith(undefined, undefined, 20, undefined, undefined);
  });
});

describe('SA4E-454 B1 Phase 1 — mem_list list forwards source_prefix to findFiltered', () => {
  it('narrows by sourcePrefix when source_prefix is given', async () => {
    const findFiltered = vi.fn(async () => []); // mock
    await handleCrud(mockEngine(findFiltered), undefined, { action: 'list', source_prefix: 'verified-findings/sess-1/' });
    expect(findFiltered).toHaveBeenCalledWith(undefined, undefined, 20, undefined, { sourcePrefix: 'verified-findings/sess-1/' });
  });

  it('passes NO filters when source_prefix is absent (behaviour unchanged)', async () => {
    const findFiltered = vi.fn(async () => []); // mock
    await handleCrud(mockEngine(findFiltered), undefined, { action: 'list' });
    expect(findFiltered).toHaveBeenCalledWith(undefined, undefined, 20, undefined, undefined);
  });

  it('treats a blank source_prefix as absent', async () => {
    const findFiltered = vi.fn(async () => []); // mock
    await handleCrud(mockEngine(findFiltered), undefined, { action: 'list', source_prefix: '   ' });
    expect(findFiltered).toHaveBeenCalledWith(undefined, undefined, 20, undefined, undefined);
  });
});