/**
 * SA4E-470 — the LLM seam of the CRAG rewrite: the shipped LLMService behind the LLMClient adapter
 * (same pattern as dispatchers/generate.ts). Tests inject a fake LLM with setCragLlm.
 */
import { LLMService } from '../llm/LLMService.js';
import { LLMClient } from '../generation/LLMClient.js';
let override: LLMClient | null | undefined;
let shared: LLMClient | undefined;
/** Test seam: a fake client, null = no LLM, undefined = the real service. */
export function setCragLlm(client: LLMClient | null | undefined): void {
  override = client;
}
/** The client used for query rewrites (null when a test disabled the LLM). */
export function getCragLlm(): LLMClient | null {
  if (override !== undefined) return override;
  shared ??= new LLMClient(new LLMService());
  return shared;
}
