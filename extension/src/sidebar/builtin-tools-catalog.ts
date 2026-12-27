/**
 * Catalog of local built-in session-host tools (SA4E-483) so `Tools & Approvals`
 * displays & governs ALL tools in one table (MCP + Sandbox + Built-in).
 */
import type { LocalToolInfo } from './tool-catalog-merge';

export const BUILTIN_LOCAL_TOOLS: readonly LocalToolInfo[] = [
  {
    name: 'read',
    kind: 'Built-in',
    description: 'Read local file contents (guarded: blocks .env/keys + masks secrets & PII)',
    parameters: { type: 'object', properties: { path: { type: 'string' }, offset: { type: 'number' }, limit: { type: 'number' } }, required: ['path'] },
  },
  {
    name: 'grep',
    kind: 'Built-in',
    description: 'Search text across workspace files (guarded: masks secrets & PII)',
    parameters: { type: 'object', properties: { pattern: { type: 'string' }, path: { type: 'string' }, glob: { type: 'string' } }, required: ['pattern'] },
  },
  {
    name: 'find',
    kind: 'Built-in',
    description: 'Find files by glob pattern in the workspace',
    parameters: { type: 'object', properties: { pattern: { type: 'string' }, path: { type: 'string' } }, required: ['pattern'] },
  },
  {
    name: 'ls',
    kind: 'Built-in',
    description: 'List directory entries in the workspace',
    parameters: { type: 'object', properties: { path: { type: 'string' } } },
  },
  {
    name: 'edit',
    kind: 'Built-in',
    description: 'Edit local file (guarded: sensitive path block + staged patch gate)',
    parameters: { type: 'object', properties: { path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'write',
    kind: 'Built-in',
    description: 'Write local file (guarded: sensitive path block + staged patch gate)',
    parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
  },
  {
    name: process.platform === 'win32' ? 'powershell' : 'bash',
    kind: 'Built-in',
    description: 'Local shell tool (omitted when engine sandbox is pinned)',
    parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] },
  },
  {
    name: 'workspace_info',
    kind: 'Built-in',
    description: 'Inspect workspace orientation and repository structure',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'read_code_block',
    kind: 'Built-in',
    description: 'Read targeted symbol/line range instead of whole file',
    parameters: { type: 'object', properties: { path: { type: 'string' }, symbol: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'kb_batch_index',
    kind: 'Built-in',
    description: 'Managed durable background KB document indexing job tool',
    parameters: { type: 'object', properties: { action: { type: 'string' }, dir: { type: 'string' }, jobId: { type: 'string' } }, required: ['action'] },
  },
];
