/**
 * Code symbol summary + vector embedding task handlers — extracted from TaskWorker.
 * SA4E-99: LLM summary + pseudo code for code symbols (graph_nodes.label update).
 */
import type { PendingTask } from './models.js';
import type { CodeSummaryDeps, LlmServiceLike } from './worker-context.js';
import { persistLiveEmbedding } from '../vector/vector-writer.js';
import { safeMaskForEmbedding } from '../security/GovernedMasker.js';

/** SA4E-99: System prompt for code symbol summary + pseudo code generation. */
const CODE_ENRICHMENT_SYSTEM_PROMPT = `You are a code documentation generator. Given a code symbol (function, class, method), produce a concise summary and pseudo code.

## Output Format
Return ONLY valid JSON (no markdown, no code fences):

{
  "summary": "1-2 sentence description of what this symbol does, its purpose and key behavior",
  "pseudo_code": "Simplified pseudo code showing the algorithm/logic flow (max 10 lines)"
}

## Rules
- summary: max 200 chars, describe WHAT it does and WHY (business purpose)
- pseudo_code: simplified logic flow, not the actual code. Use plain English + simple control flow
- For classes: summary describes responsibility, pseudo_code lists key methods and their roles
- For functions: summary describes input→output, pseudo_code shows algorithm steps

## Example

Input: function calculateDiscount(order, customer)
Output: {"summary":"Calculates order discount based on customer loyalty tier and order total.","pseudo_code":"1. Get customer tier (gold/silver/bronze)\\n2. If tier=gold AND total>100: discount=20%\\n3. If tier=silver AND total>50: discount=10%\\n4. Apply max discount cap from config\\n5. Return final discounted price"}`;

/** Build prompt for code symbol summary generation. */
export function buildCodeSummaryPrompt(
  name: string, kind: string, signature: string | null, body: string, filePath: string,
): string {
  const sig = signature ? `\nSignature: ${signature}` : '';
  return `/no_think\n\nSymbol: ${name}\nKind: ${kind}\nFile: ${filePath}${sig}\n\nBody:\n\`\`\`\n${body.slice(0, 4000)}\n\`\`\``;
}

/** Parse LLM response for code summary. Falls back to name if parse fails. */
export function parseCodeSummaryResponse(
  llmOutput: string, name: string, kind: string,
): { summary: string; pseudoCode: string } {
  const defaults = { summary: `${kind}: ${name}`, pseudoCode: '' };
  if (!llmOutput || llmOutput.trim().length === 0) return defaults;
  try {
    const jsonMatch = llmOutput.match(/\{[\s\S]*"summary"[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        summary: (parsed.summary || defaults.summary).slice(0, 300),
        pseudoCode: (parsed.pseudo_code || parsed.pseudoCode || '').slice(0, 2000),
      };
    }
  } catch { /* fallback */ }
  // Fallback: treat first line as summary
  const lines = llmOutput.trim().split('\n');
  return { summary: lines[0].slice(0, 300), pseudoCode: lines.slice(1).join('\n').slice(0, 2000) };
}

/**
 * SA4E-99: Generate LLM summary + pseudo code for a code symbol.
 * Reads symbol body from body_embeddings, calls LLM, updates graph_nodes.label.
 * Runs async in background queue — does not block code indexing.
 */
export async function processCodeSummaryTask(deps: CodeSummaryDeps, task: PendingTask, payload: any): Promise<void> {
  const llmService = deps.llmService;
  if (!llmService) { deps.repo.resetForRetry(task.id); return; }
  if (!hasSummarizableBody(payload)) { await deps.repo.markCompleted(task.id); return; }
  await summarizeSymbol(deps, llmService, payload);
  await deps.repo.markCompleted(task.id);
}

/** Is the body worth a summary? (no body or a body shorter than 20 chars). */
function hasSummarizableBody(payload: any): boolean {
  const body = payload?.body as string | undefined;
  if (!body) return false;
  return body.length >= 20;
}

/** The LLM summary + pseudo code of one symbol (the failure is non-fatal). */
async function summarizeSymbol(deps: CodeSummaryDeps, llmService: LlmServiceLike, payload: any): Promise<void> {
  const { symbol_id, name, kind, signature, body, file_path } = payload;
  const prompt = buildCodeSummaryPrompt(name, kind, signature, body, file_path);
  try {
    const response = await completeWithTimeout(llmService, deps.config.llmTimeout ?? 30000, prompt);
    const parsed = parseCodeSummaryResponse(response.content, name, kind);
    await updateGraphLabel(deps, `code:${symbol_id}`, parsed.summary);
    deps.logger.debug({ symbol_id, name, component: 'TaskWorker' },
      'Code summary generated and propagated');
  } catch (err) {
    deps.logger.warn({ symbol_id, name, err, component: 'TaskWorker' },
      'Code summary LLM failed (non-fatal)');
  }
}

/** The LLM call, bounded by the configured timeout. */
async function completeWithTimeout(
  llmService: LlmServiceLike, timeoutMs: number, prompt: string,
): Promise<{ content: string }> {
  return Promise.race([
    llmService.complete([
      { role: 'system', content: CODE_ENRICHMENT_SYSTEM_PROMPT },
      { role: 'user', content: prompt },
    ]),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
  ]);
}

/** Store the short summary as the label of the graph node. */
async function updateGraphLabel(deps: CodeSummaryDeps, entryId: string, summary: string): Promise<void> {
  await deps.engine.getAdapter().runAsync(
    `UPDATE graph_nodes SET label = ? WHERE entry_id = ?`,
    [summary.slice(0, 60), entryId],
  );
}

export async function processVectorEmbeddingTask(deps: CodeSummaryDeps, task: PendingTask, payload: any): Promise<void> {
  if (!deps.embeddingService) { deps.repo.resetForRetry(task.id); return; }
  const maskedText = await maskedTaskText(deps, task, payload);
  if (maskedText === null) { deps.repo.resetForRetry(task.id); return; }
  const adapter = deps.engine.getAdapter();
  // Obsolete-task guard: the entry was deleted after the task was enqueued.
  // FK (entry_id → knowledge_entries) would reject the insert; matching the
  // old semantics, an obsolete embedding job completes instead of retrying.
  if (!(await entryStillExists(adapter, task.entry_id))) {
    deps.repo.markCompleted(task.id);
    return;
  }
  const { vector, modelId } = await deps.embeddingService.generateEmbeddingDetailed(maskedText);
  await persistLiveEmbedding(adapter, deps.logger, {
    entryId: task.entry_id,
    vector,
    modelId,
    text: maskedText,
  });
  await deps.repo.markCompleted(task.id);
}

/**
 * B-19 (TDD §7.2): the MASKED payload of the task.
 *
 * `null` means that the gate failed — the caller refuses the task (fail
 * closed, ZERO vector). The raw body never reaches the embedding service.
 */
async function maskedTaskText(
  deps: CodeSummaryDeps, task: PendingTask, payload: unknown,
): Promise<string | null> {
  const masked = await safeMaskForEmbedding(String((payload as { text?: unknown })?.text ?? ''));
  if (masked !== null) return masked;
  deps.logger.error({ taskId: task.id, component: 'GovernedMasker' },
    'The masking gate failed — the embedding task is refused (fail closed)');
  return null;
}

/** Does the entry of the task still exist? */
async function entryStillExists(
  adapter: { allAsync: (sql: string, params?: unknown[]) => Promise<unknown[]> }, entryId: number,
): Promise<boolean> {
  const entry = await adapter.allAsync(
    'SELECT id FROM knowledge_entries WHERE id = ?',
    [entryId],
  );
  return Array.isArray(entry) && entry.length > 0;
}
