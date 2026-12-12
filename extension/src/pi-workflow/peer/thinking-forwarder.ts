/**
 * Coalesces worker thinking deltas (A4) so the webview does not receive a
 * postMessage per token. Flushes on a timer, when the buffer is large, before
 * every tool event and at settle. Content is never logged.
 */
import { ThinkingBuffer } from './thinking-forwarder-buffer.js';
import type { PeerThinkingLiveEvent } from './models/peer-thinking-event.js';

/** Default coalescing window in ms. */
export const THINKING_FLUSH_MS = 80;
/** Default buffer size that forces an immediate flush. */
export const THINKING_MAX_CHARS = 240;

/** Handle returned by `createThinkingForwarder`. */
export interface ThinkingForwarder {
  push(text: string): void;
  flush(): void;
  dispose(): void;
}

/** Creates a forwarder that emits coalesced events for `tabId`. */
export function createThinkingForwarder(
  emit: (e: PeerThinkingLiveEvent) => void,
  tabId: string,
  opts: { flushMs?: number; maxChars?: number } = {},
): ThinkingForwarder {
  const flushMs = opts.flushMs ?? THINKING_FLUSH_MS;
  const maxChars = opts.maxChars ?? THINKING_MAX_CHARS;
  const buffer = new ThinkingBuffer(emit, tabId, flushMs, maxChars);
  return {
    push: (text: string): void => buffer.push(text),
    flush: (): void => buffer.flush(),
    dispose: (): void => buffer.dispose(),
  };
}
