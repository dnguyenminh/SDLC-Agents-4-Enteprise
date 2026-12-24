/**
 * SA4E-472 — production composition of the Self-RAG gate. `PreTurnRetrievalGate` is what the session
 * host's turn executor calls BEFORE the tool loop (before `session.prompt`). Flag OFF (admin config
 * `kbRag.selfRagEnabled`) = no retrieval is added, so today's behavior is unchanged (BR-472-07).
 * Flag ON = the RetrievalGraderNode decides SKIP / RETRIEVE / RETRY and the kept segments are
 * prepended to the prompt as a context block. Any failure is fail-open (no block, turn continues).
 */
import { logger } from '../../../logger';
import { DEFAULT_RETRIEVAL_CONFIG } from '../../../pi-agent/context-retrieval/types';
import { ContextRetriever } from '../../../pi-agent/context-retriever';
import { createMcpSearchProvider } from '../../../pi-agent/context-retrieval/search-provider';
import type { McpBridge } from '../../../mcp/mcp-bridge';
import type { EngineSessionClientConfig } from '../../../pi-agent/engine-session-client';
import type { RetrievalResult } from '../../../pi-agent/context-retrieval/types';
import { RetrievalGraderNode } from '../rag-grader-nodes';
import { AdminConfigGateSettingsSource, type IGateSettingsSource } from './gate-settings-source';

/** The seam the turn executor consumes. */
export interface IPreTurnRetrieval {
  /** The context block to prepend to the prompt, or undefined (flag off / skipped / nothing found). */
  contextBlockFor(query: string, sessionId?: string): Promise<string | undefined>;
}

/** Render the retrieved files as one prompt block (already token-budgeted by ContextRetriever). */
export function renderContextBlock(result: RetrievalResult | undefined): string | undefined {
  const files = result?.contextFiles ?? [];
  if (files.length === 0) return undefined;
  const body = files.map((f) => `### ${f.path}\n${f.outline}`).join('\n\n');
  return `[RETRIEVED CONTEXT]\n${body}\n[/RETRIEVED CONTEXT]`;
}

export class PreTurnRetrievalGate implements IPreTurnRetrieval {
  constructor(private readonly node: RetrievalGraderNode, private readonly settings: IGateSettingsSource) {}

  async contextBlockFor(query: string, sessionId?: string): Promise<string | undefined> {
    try {
      if (!(await this.settings.get()).enabled) return undefined;
      const out = await this.node.run({ query, sessionId });
      return out.decision === 'SKIP_RETRIEVE' ? undefined : renderContextBlock(out.result);
    } catch (err) {
      logger.warn('Self-RAG pre-turn gate failed, turn continues without retrieved context', {
        error: (err as Error).message,
      });
      return undefined;
    }
  }
}

/**
 * Production factory: the real ContextRetriever (MCP code_search/mem_search) + the admin-config
 * settings source. Returns undefined when the host has no MCP bridge or engine config (gate not built).
 */
export function createPreTurnRetrievalGate(opts: {
  workspaceRoot: string; mcpBridge?: unknown; engineSessionConfig?: EngineSessionClientConfig;
}): IPreTurnRetrieval | undefined {
  if (!opts.mcpBridge || !opts.engineSessionConfig) return undefined;
  const searchProvider = createMcpSearchProvider(DEFAULT_RETRIEVAL_CONFIG, opts.mcpBridge as McpBridge);
  const retriever = new ContextRetriever({ searchProvider, rootDir: opts.workspaceRoot });
  const settings = new AdminConfigGateSettingsSource(opts.engineSessionConfig);
  return new PreTurnRetrievalGate(new RetrievalGraderNode({ retriever, settings }), settings);
}
