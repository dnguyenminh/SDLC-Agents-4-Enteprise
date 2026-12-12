/**
 * SA4E-445 Z4 — compact the RESOLVED tool errors out of the context window.
 *
 * Evidence: the `ErrorLedger` records every tool failure, but NOTHING read it
 * to render or compact — the ENOENT answers with their `[REAL LISTING]`
 * (700–1.200 chars each) stayed in the transcript until the eviction sweep
 * removed REAL code reads instead.
 *
 * A failed tool result that is already SUPERSEDED (a successful tool step came
 * after it) is replaced by ONE line of ~80 chars. The failure of the CURRENT
 * turn (nothing successful after it yet) is KEPT — the model still needs it.
 */
import type { Message } from '@earendil-works/pi-ai';
import { flattenContent } from './messages.js';

/** The markers that mark a tool result as a FAILED lookup. */
const ERROR_MARKERS = ['FILE_NOT_FOUND', 'ENOENT', 'OUT_OF_SCOPE', 'ALREADY_MISSING', 'REJECTED:'];

/** The target (path / argument) mentioned in the error text. */
function extractTarget(text: string): string {
  const quoted = text.match(/["'`]([^"'`\n]{1,120})["'`]/);
  if (quoted) return quoted[1];
  const pathLike = text.match(/[\w.\\/()-]{3,120}\.[A-Za-z0-9]{1,6}/);
  return pathLike ? pathLike[0] : 'target';
}

/** The short error code of the failure. */
function extractCode(text: string): string {
  const found = ERROR_MARKERS.find((m) => text.includes(m));
  return found ? found.replace(':', '') : 'ERROR';
}

/** True when the tool result carries an error marker. */
function isErrorResult(msg: Message, text: string): boolean {
  const m = msg as { isError?: boolean };
  if (m.isError === true) return true;
  return ERROR_MARKERS.some((marker) => text.includes(marker));
}

/** The one-line replacement of a failed tool result (~80 chars). */
function compactLine(toolName: string, text: string): string {
  return `[resolved-error: ${toolName}(${extractTarget(text)}) failed earlier (${extractCode(text)}) — do not retry]`;
}

/**
 * Replace every SUPERSEDED failed tool result by one compact line.
 * @param messages - The transcript (never mutated)
 * @returns The compacted transcript + the number of compacted errors
 */
export function compactResolvedToolErrors(
  messages: ReadonlyArray<Message>,
): { messages: Message[]; compactedErrors: number } {
  let lastSuccess = -1;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i] as { role?: string; isError?: boolean };
    if (m.role === 'toolResult' && m.isError !== true) lastSuccess = i;
  }
  let compacted = 0;
  const out = messages.map((msg, i) => {
    if (i >= lastSuccess) return msg;
    const m = msg as { role?: string; toolName?: string; content?: unknown };
    if (m.role !== 'toolResult') return msg;
    const text = flattenContent(m.content);
    if (!isErrorResult(msg, text)) return msg;
    compacted++;
    return { ...msg, content: [{ type: 'text' as const, text: compactLine(m.toolName ?? 'tool', text) }] } as Message;
  });
  return { messages: out, compactedErrors: compacted };
}
