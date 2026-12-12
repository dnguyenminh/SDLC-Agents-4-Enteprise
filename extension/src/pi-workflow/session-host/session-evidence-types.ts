/**
 * Types and metadata schemas for SessionEvidenceStore.
 * Enforces session isolation across working evidence.
 */

export type EvidenceCategory =
  | 'compiler_error'
  | 'test_failure'
  | 'architectural_violation'
  | 'bug'
  | 'ast_symbol'
  /** SA4E-445 S1-F3: per-tool call/outcome digest captured at batch checkpoints. */
  | 'tool_activity';

export interface EvidenceRecord {
  id: string; // e.g. "ev-1", "ev-2"
  sessionId: string; // strictly identified with sessionId
  toolCallId?: string;
  filePath?: string;
  lineNumber?: number;
  category: EvidenceCategory;
  title: string;
  description: string;
  snippet?: string;
  timestamp: number;
}

export type NewEvidenceInput = Omit<EvidenceRecord, 'id' | 'timestamp' | 'sessionId'> &
  Partial<Pick<EvidenceRecord, 'id' | 'timestamp' | 'sessionId'>>;

export interface EvidenceKbMetadata {
  source: string;
  tags: string;
  type: string;
  scope: string;
}

export interface EvidenceKbPayload {
  title: string;
  content: string;
  metadata: EvidenceKbMetadata & {
    id: string;
    sessionId: string;
    category: EvidenceCategory;
    filePath?: string;
    lineNumber?: number;
    toolCallId?: string;
    timestamp: number;
  };
}

export interface EvidenceKbBridge {
  callTool?(name: string, args: Record<string, unknown>, timeoutMs?: number): Promise<unknown>;
  search?(query: string, options?: unknown): Promise<unknown[]>;
  delete?(id: string | number): Promise<unknown>;
}

export function buildEvidenceKbMetadata(sessionId: string, category: EvidenceCategory): EvidenceKbMetadata {
  return {
    source: `chat-session:${sessionId}`,
    tags: `working-evidence,session:${sessionId},category:${category}`,
    type: 'WORKING_EVIDENCE',
    scope: 'SESSION',
  };
}

export function formatEvidenceForKb(record: EvidenceRecord, sessionId = record.sessionId): EvidenceKbPayload {
  const meta = buildEvidenceKbMetadata(sessionId, record.category);
  const snippetPart = record.snippet ? `\nSnippet:\n${record.snippet}` : '';
  return {
    title: `[${record.category}] ${record.title}`,
    content: `${record.title}\n${record.description}${snippetPart}`,
    metadata: {
      ...meta,
      id: record.id,
      sessionId,
      category: record.category,
      ...(record.filePath ? { filePath: record.filePath } : {}),
      ...(record.lineNumber !== undefined ? { lineNumber: record.lineNumber } : {}),
      ...(record.toolCallId ? { toolCallId: record.toolCallId } : {}),
      timestamp: record.timestamp,
    },
  };
}
