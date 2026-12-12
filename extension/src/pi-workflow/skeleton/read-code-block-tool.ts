/** SA4E-445 — read_code_block (CLIENT-side). */

import * as fs from 'node:fs';
import * as crypto from 'node:crypto';
import { Type } from 'typebox';
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import type { SymbolLocator } from './symbol-locator.ts';
import { logger } from '../../logger.js';
import { resolveWorkspaceFile } from '../../pi-agent/context-retrieval/workspace-path-resolver.js';
import { runReadCodeBlock } from './read-code-block-run.js';
export { runReadCodeBlock };

export const READ_CODE_BLOCK_TOOL_NAME = 'read_code_block';

/** Hard cap — never a whole-file read (mirrors read_method MAX_SLICE_LINES). */
export const MAX_READ_CODE_BLOCK_LINES = 800;

/** Creates the read_code_block AgentTool (legacy AgentTool shape — mirrors
 * createReadMethodTool; session shape applied via toSessionToolDefinition). */
export function createReadCodeBlockTool(workspaceRoot: string, locator: SymbolLocator): AgentTool {
  return {
    name: READ_CODE_BLOCK_TOOL_NAME,
    label: 'Read code block',
    description: 'Read a line range from the live workspace (re-indexes if stale). Returns JSON envelope.',
    parameters: Type.Object({
      file_path: Type.String({ minLength: 1 }),
      start_line: Type.Number(),
      end_line: Type.Number(),
    }),
    execute: async (_toolCallId: string, params: { file_path: string; start_line: number; end_line: number }): Promise<AgentToolResult<unknown>> => {
      const envelope = await runReadCodeBlock(workspaceRoot, locator, params);
      return { content: [{ type: 'text', text: JSON.stringify(envelope) }], details: envelope } as unknown as AgentToolResult<unknown>;
    },
  } as unknown as AgentTool;
}