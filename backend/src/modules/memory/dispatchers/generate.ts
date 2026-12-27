/**
 * mem_generate MCP tool handler — SA4E-462 (TDD §5.2).
 *
 * Fail-closed project context: the projectId comes ONLY from the trusted
 * scope stamp (`__projectId` / `_projectContext` — never from client args,
 * SEC-02). Missing scope → `PROJECT_CONTEXT_REQUIRED` error result.
 * The LLM access rides the GenerationService → LLMService facade — no new
 * provider client (BR-W4-09).
 */
import type { DispatchContext } from './dispatcher.js';
import { LLMService } from '../llm/LLMService.js';
import {
  GenerationService,
  type GenerationServiceDeps,
} from '../generation/GenerationService.js';
import type { GenerateRequest } from '../generation/types.js';

type Args = Record<string, unknown>;

let cached: { service: GenerationService; db: unknown } | null = null;
let llmOverride: LLMService | null = null;
/** DI seam: inject the LLM (tests use a scripted fake); null restores the default. */
export function setGenerateLlm(llm: LLMService | null): void {
  llmOverride = llm;
  cached = null;
}

/** The per-db GenerationService singleton (module-level lazy wiring). */
function resolveService(ctx: DispatchContext): GenerationService | null {
  if (!ctx.dbAdapter) return null;
  if (cached && cached.db === ctx.dbAdapter) return cached.service;
  const deps: GenerationServiceDeps = {
    db: ctx.dbAdapter, llm: llmOverride ?? new LLMService(), engine: ctx.engine, embedder: null,
  };
  cached = { service: new GenerationService(deps), db: ctx.dbAdapter };
  return cached.service;
}

/** The trusted projectId — stamped scope only (fail-closed, TDD §5.2). */
function trustedProjectId(args: Args, ctx: DispatchContext): string | null {
  const stamped = args.__projectId;
  if (typeof stamped === 'string' && stamped.trim()) return stamped;
  const inner = args._projectContext as { projectId?: string } | undefined;
  const innerId = typeof inner?.projectId === 'string' ? inner.projectId : '';
  if (innerId.trim()) return innerId;
  void ctx;
  return null;
}

/**
 * The `mem_generate` tool: query (required) + optional session_id, context
 * segments and loop options. Returns the full GenerateResponse JSON.
 */
export async function handleGenerate(ctx: DispatchContext, args: Args): Promise<string | null> {
  const service = resolveService(ctx);
  if (!service) return JSON.stringify({ error: 'NOT_AVAILABLE', message: 'generation is not wired (no db adapter)' });
  const projectId = trustedProjectId(args, ctx);
  if (!projectId) {
    return JSON.stringify({ error: 'PROJECT_CONTEXT_REQUIRED', message: 'Thiếu project context' });
  }
  const request = toGenerateRequest(args, projectId);
  try {
    return JSON.stringify(await service.generate(request));
  } catch (err) {
    const code = (err as { code?: string }).code ?? 'RAG_GENERATION_FAILED';
    return JSON.stringify({ error: code, message: err instanceof Error ? err.message : String(err) });
  }
}

/** Map the tool args onto the §3.2 GenerateRequest (scope keys stripped). */
function toGenerateRequest(args: Args, projectId: string): GenerateRequest {
  return {
    query: String(args.query ?? ''),
    projectId,
    actor: typeof args.__userId === 'string' ? args.__userId : 'mcp-tool',
    sessionId: typeof args.session_id === 'string' ? args.session_id : undefined,
    segments: Array.isArray(args.context) ? (args.context as GenerateRequest['segments']) : undefined,
    options: (args.options as GenerateRequest['options']) ?? undefined,
  };
}
