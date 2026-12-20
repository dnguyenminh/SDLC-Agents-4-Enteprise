/** Tier 1 tool definitions — high-frequency standalone tools. */

import { baseDirSchemaProperties } from '../../../shared/base-dir-schema.js';

export const TIER1_TOOLS = [
  {
    name: 'mem_search',
    // SA4E-461 IC-49 (AC2.7/BR-W2-10): the description matches the shipped
    // behaviour bit-for-bit — the default path is lexical FTS (BM25) +
    // composite scoring with the Pega graph fallback; the hybrid 3-leg RRF
    // path (BM25 + vector + graph) runs when KB_HYBRID_SEARCH_ENABLED=1
    // (H6: dark by default until the C7/C8 exposure gate). Description and
    // code change ship in the SAME commit.
    description: 'Search local workspace memory. Default: lexical FTS (BM25) + composite scoring with Pega graph fallback. '
      + 'When KB_HYBRID_SEARCH_ENABLED=1: hybrid RRF retrieval across BM25 + vector + graph legs (RRF_K=60, composite score preserved), '
      + 'fail-closed project/scope filters, source-labelled packaged context, and a degraded flag when the vector leg fails. '
      + 'Missing project context => PROJECT_CONTEXT_REQUIRED error (never a silent empty result).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query' },
        limit: { type: 'number', description: 'Max results (default 10)' },
        tier: { type: 'string', description: 'Filter by tier: WORKING, EPISODIC, SEMANTIC, PROCEDURAL' },
        type: { type: 'string', description: 'Filter by type: DECISION, ERROR_PATTERN, ARCHITECTURE, etc. WORKER_FINDING entries are hidden unless type=WORKER_FINDING is given.' },
        source_prefix: { type: 'string', description: 'Only entries whose source starts with this prefix (e.g. worker-findings/<sessionId>/)' },
        include_worker_findings: {
          type: 'boolean',
          description: 'Include WORKER_FINDING entries (session-scoped raw worker output). Default false. '
            + 'REQUIRES a session-shaped source_prefix (worker-findings|worker-verdicts|temp-kb)/<uuid>/); '
            + 'the request is rejected without it. WORKER_TASK is never included.',
        },
        tags: { type: 'string', description: 'Only entries carrying ALL these comma-separated tags' },
        scope: { type: 'string', description: 'Filter by scope: USER, PROJECT, SHARED, all (default: auto from context)' },
        detail: { type: 'boolean', description: 'If true, include content preview (default: summary only)' },
        max_context_tokens: {
          type: 'number',
          description: 'Hybrid mode only: token budget for the packaged context (default 4000). '
            + 'Every packaged segment carries its source label (file + page/heading + chunk id).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'mem_ingest',
    description: 'Store a knowledge entry into local workspace memory (decision, error pattern, lesson learned, etc).',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Full content of the knowledge entry' },
        summary: { type: 'string', description: 'Brief summary (auto-generated if omitted)' },
        type: { type: 'string', description: 'Type: DECISION, ERROR_PATTERN, ARCHITECTURE, API_DESIGN, REQUIREMENT, LESSON_LEARNED, PROCEDURE, CONTEXT, WORKER_FINDING (session-scoped raw worker output; hidden from normal search)' },
        scope: { type: 'string', description: 'Visibility scope: USER (private), PROJECT (team), SHARED (company). Default: USER' },
        user_id: { type: 'string', description: 'Owner user ID (auto from context if omitted)' },
        source: { type: 'string', description: 'Source identifier (file path, ticket, etc)' },

        tags: { type: 'string', description: 'Comma-separated tags' },
        agent_name: { type: 'string', description: 'Agent name (SM, BA, SA, DEV, QA, DevOps, etc.)' },
      },
      required: ['content'],
    },
  },
  {
    name: 'mem_ingest_file',
    description: 'Ingest a document by file path. Extension auto-reads file and sends content_base64 to backend. Zero-context for LLM: just provide file_path.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: { type: 'string', description: 'Path to document file (relative to workspace or absolute)' },
        content_base64: { type: 'string', description: 'Base64-encoded file content (injected by extension proxy)' },
        type: { type: 'string', description: 'Knowledge type: REQUIREMENT, ARCHITECTURE, DECISION, PROCEDURE, CONTEXT (default: CONTEXT)' },
        scope: { type: 'string', description: 'Visibility scope: USER (private), PROJECT (team), SHARED (company). Default: USER' },
        format: { type: 'string', description: 'Format: markdown (default) or text' },
        ...baseDirSchemaProperties('file_path'),
      },
      required: ['file_path'],
    },
  },
];
