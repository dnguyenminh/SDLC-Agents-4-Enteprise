/**
 * Tool-evidence extension (SA4E-445 B2).
 *
 * A hidden inline Pi extension that LEARNS which tools this repository actually
 * uses: it records the tools the model called, counts the prompts in which a
 * loaded tool was left alone, and closes the session with the updated streaks.
 *
 * The extension only MEASURES. The pruning itself happens where the loadout is
 * built, so the evidence is available to the NEXT session — a tool that was
 * loaded and never used is dropped from the loadout that follows, and one that
 * was used is protected for good.
 */
import type { ExtensionAPI, InlineExtension } from '@earendil-works/pi-coding-agent';
import { ToolEvidenceStore, type ToolEvidenceOptions } from './tool-evidence.js';

export const TOOL_EVIDENCE_EXTENSION_NAME = 'sa4e-tool-evidence';

/** Options of the tool-evidence extension. */
export interface ToolEvidenceExtensionOptions extends ToolEvidenceOptions {
  /** Set false to stop observing (the persisted evidence is kept). */
  enabled?: boolean;
}

/** Counts the tools that were called and the prompts that passed. */
function registerObservers(
  pi: ExtensionAPI,
  store: ToolEvidenceStore,
  opts: ToolEvidenceExtensionOptions,
): void {
  pi.on('tool_result', (event) => {
    if (opts.enabled === false) return undefined;
    store.noteUsage(event.toolName);
    return undefined;
  });
  pi.on('message_end', () => {
    if (opts.enabled === false) return undefined;
    store.notePrompt();
    return undefined;
  });
}

/** Closes the session with the tools that were loaded. */
function registerSessionEnd(
  pi: ExtensionAPI,
  store: ToolEvidenceStore,
  opts: ToolEvidenceExtensionOptions,
  loaded: () => string[],
): void {
  const close = () => {
    if (opts.enabled === false) return undefined;
    store.endSession(loaded());
    return undefined;
  };
  pi.on('agent_end', close);
  pi.on('session_shutdown', close);
}

/** Wires the tool-evidence handlers onto the Pi extension API. */
function registerToolEvidence(pi: ExtensionAPI, opts: ToolEvidenceExtensionOptions): void {
  const store = ToolEvidenceStore.load(opts);
  let loaded: string[] = [];
  pi.on('agent_start', () => {
    loaded = pi.getActiveTools ? pi.getActiveTools() : [];
  });
  registerObservers(pi, store, opts);
  registerSessionEnd(pi, store, opts, () => loaded);
}

/** Builds the hidden tool-evidence extension. */
export function createToolEvidenceExtension(opts: ToolEvidenceExtensionOptions): InlineExtension {
  return {
    name: TOOL_EVIDENCE_EXTENSION_NAME,
    hidden: true,
    factory: (pi) => registerToolEvidence(pi, opts),
  };
}
