import type { EngineSessionPin } from './types.js';

/** True when a durable run or pinned index snapshot activates the engine. */
export function isEnginePinActive(pin: EngineSessionPin | undefined): boolean {
  return Boolean(pin?.runId || (pin?.sessionId && pin?.indexSnapshotId));
}
