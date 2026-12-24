/**
 * SA4E-472 shared fixtures: a scripted retriever (counts calls = "the retrieval tool"), a settings
 * source and a fake rewrite LLM. No real model or network is used.
 */
import { vi } from 'vitest';
import type { RetrievalResult } from '../../../pi-agent/context-retrieval/types';
import { DEFAULT_RETRIEVAL_GATE_CONFIG, type RetrievalGateConfig } from '../../../pi-agent/models/RetrievalGate';
import type { IGateSettingsSource } from '../rag-grader/gate-settings-source';

/** A retrieval result with the given (path, outline, tokens) files. */
export function result(query: string, files: Array<[string, string, number]>): RetrievalResult {
  const contextFiles = files.map(([path, outline, tokens]) => ({ path, outline, tokens, tier: 'symbol' as const }));
  return { query, intent: 'LOCAL', contextFiles, totalTokens: contextFiles.reduce((s, f) => s + f.tokens, 0), tier: 'symbol' };
}

/** Retriever that answers from a script keyed by query; unknown queries return no files. */
export function scriptedRetriever(script: Record<string, RetrievalResult>) {
  return { retrieve: vi.fn(async (q: string) => script[q] ?? result(q, [])) };
}

export const settings = (over: Partial<RetrievalGateConfig> = {}): IGateSettingsSource => ({
  get: async () => ({ ...DEFAULT_RETRIEVAL_GATE_CONFIG, enabled: true, ...over }),
});

export const RELEVANT = 'cache ttl seconds expiry';
export const QUESTION = 'What is the cache ttl expiry in seconds?';
