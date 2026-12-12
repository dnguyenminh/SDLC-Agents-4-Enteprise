/**
 * Manual extension (SA4E-445 B3).
 *
 * A hidden inline Pi extension that injects the learned repository facts into
 * the system prompt and folds every finished session back into what was
 * learned.
 *
 * The behaviour lives in `manual-controller.ts`; this file only wires the Pi
 * events to it, so the controller can be reasoned about without the Pi API.
 */
import type { ExtensionAPI, InlineExtension } from '@earendil-works/pi-coding-agent';
import { ManualController, type ManualControllerOptions } from './manual-controller.js';

export { MANUAL_SECTION, carriedSection } from './manual-controller.js';

/** Options of the manual extension. */
export interface ManualExtensionOptions extends ManualControllerOptions {}

/** Wires the manual handlers onto the Pi extension API. */
function registerManual(pi: ExtensionAPI, opts: ManualExtensionOptions): void {
  const controller = new ManualController(opts);
  pi.on('session_start', (_event, ctx) => {
    controller.onSessionStart((ctx?.sessionManager?.getBranch?.() ?? []) as ReadonlyArray<unknown>);
  });
  pi.on('agent_start', () => { controller.onAgentStart(); });
  pi.on('tool_result', (event) => { controller.onToolResult(event); });
  pi.on('before_agent_start', (event) => { controller.onBeforeAgentStart(event); });
  pi.on('agent_end', () => { controller.onAgentEnd(); });
}

/** Builds the hidden manual extension. */
export function createManualExtension(opts: ManualExtensionOptions): InlineExtension {
  return {
    name: 'sa4e-manual',
    hidden: true,
    factory: (pi) => registerManual(pi, opts),
  };
}
