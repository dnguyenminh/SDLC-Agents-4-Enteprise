/**
 * SA4E-461 BR-W2-16 — shared fixtures of the write-path stamp test suites.
 */
import { ActorResolver } from '../../security/ActorResolver.js';
import { DEFAULT_ACTIVE_MODEL } from '../../vector/provenance.js';

const resolver = new ActorResolver();

/** The fake embedder — the ONNX runtime is not needed for a stamp test. */
export function fakeEmbedder(modelId = DEFAULT_ACTIVE_MODEL) {
  return {
    backendKind: () => 'onnx',
    embed: async (texts: string[]) => texts.map(() => ({
      vector: new Array(384).fill(0.1), modelId,
    })),
  };
}

/** A text sized for EXACTLY 2 chunks with the governed chunker (probe-verified window). */
export function twoChunkText(): string {
  return `kiểm thử stamp BR16 `.repeat(125);
}

/** The governed ingest input of a trusted project file. */
export function inputFor(entryId: number, projectId: string) {
  return {
    entryId, text: twoChunkText(), sourceFilePath: 'br16/stamp.md',
    sourceKind: 'project_file' as const, insideAllowedRoot: true,
    projectId, scope: 'PROJECT', type: 'DOCUMENT', tier: 'WORKING',
    actor: resolver.resolve('br16-tester'),
  };
}
