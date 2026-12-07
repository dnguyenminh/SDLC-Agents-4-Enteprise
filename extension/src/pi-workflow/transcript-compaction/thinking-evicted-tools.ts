/** Offload evicted tool output while keeping only trustworthy metadata refs. */
import type { Message } from '@earendil-works/pi-ai';
import {
  getOrCreateTempKbStore, hashCompactionKey, type OffloadTempKbInput,
} from '../session-host/temp-kb-compaction-store.js';
import { flattenContent } from './messages.js';
import { isEvictedTombstone } from './scratchpad-eviction.js';

function indexAfterToolResults(afterMsgs: ReadonlyArray<Message>): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of afterMsgs) {
    const tr = m as { role?: string; toolCallId?: unknown; content?: unknown };
    if (tr.role !== 'toolResult' || typeof tr.toolCallId !== 'string') continue;
    map.set(tr.toolCallId, flattenContent(tr.content).trim());
  }
  return map;
}

interface ToolMetadata { filePath?: string; digest: string; fileLineRefs: string[] }
function emptyMetadata(raw: string): ToolMetadata {
  return { digest: raw.slice(0, 180), fileLineRefs: [] };
}

/** Only a successful read envelope may contribute a file/line reference. */
function metadataOf(toolName: unknown, raw: string): ToolMetadata {
  if (toolName !== 'read' && toolName !== 'read_code_block') return emptyMetadata(raw);
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const valid = value.status === 'ok' && typeof value.filePath === 'string' &&
      Number.isFinite(value.startLine) && Number.isFinite(value.endLine) &&
      (typeof value.contentHash === 'string' || typeof value.content === 'string');
    if (!valid) return emptyMetadata(raw);
    const ref = `${value.filePath}:${value.startLine}-${value.endLine}`;
    return { filePath: value.filePath as string, digest: `Read ${ref}`, fileLineRefs: [ref] };
  } catch { return emptyMetadata(raw); }
}

function toolResultPayload(
  tr: { toolCallId?: unknown; toolName?: unknown }, raw: string,
  idx: number, store: ReturnType<typeof getOrCreateTempKbStore>,
): OffloadTempKbInput {
  const metadata = metadataOf(tr.toolName, raw);
  return {
    sessionId: store.sessionId, workspaceRoot: store.workspaceRoot,
    sourceKey: hashCompactionKey('tool', raw), kind: 'tool_result', turnIndex: idx,
    toolCallId: tr.toolCallId as string, toolName: tr.toolName as string,
    filePath: metadata.filePath, rawContent: raw, digest: metadata.digest,
    fileLineRefs: metadata.fileLineRefs, verifiedFacts: [], deadEnds: [],
  };
}

function offloadEvictedMessage(
  m: Message, idx: number, afterByCallId: Map<string, string>,
  store: ReturnType<typeof getOrCreateTempKbStore>,
): void {
  const tr = m as { role?: string; toolCallId?: unknown; toolName?: unknown; content?: unknown };
  if (tr.role !== 'toolResult' || typeof tr.toolCallId !== 'string') return;
  const raw = flattenContent(tr.content).trim();
  if (!raw || isEvictedTombstone(raw, tr.toolCallId)) return;
  const afterText = afterByCallId.get(tr.toolCallId);
  if (afterText !== undefined && !isEvictedTombstone(afterText, tr.toolCallId)) return;
  store.offload(toolResultPayload(tr, raw, idx, store));
}

/** Offload evicted results exactly once per distinct raw content. */
export function offloadEvictedToolsToTempKb(
  beforeMsgs: ReadonlyArray<Message>, afterMsgs: ReadonlyArray<Message>,
  opts: { sessionId?: string; workspaceRoot?: string },
): void {
  if (!opts.sessionId) return;
  const store = getOrCreateTempKbStore(opts.sessionId, opts.workspaceRoot);
  const afterByCallId = indexAfterToolResults(afterMsgs);
  beforeMsgs.forEach((m, idx) => offloadEvictedMessage(m, idx, afterByCallId, store));
}
