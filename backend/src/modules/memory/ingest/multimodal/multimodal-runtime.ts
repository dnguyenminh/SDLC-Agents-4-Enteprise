/**
 * SA4E-473 — runtime holder of the OCR/VLM collaborators (the convert resolver and the LLMService the
 * dispatcher received) and the read-only `ocrProviderStatus` row of the admin config screen.
 */
import type { LLMService } from '../../llm/LLMService.js';
import type { ConvertToolResolver } from '../ConvertToolResolver.js';
import { LlmVlmClient, type VlmClient } from './vlm.js';
import type { OcrProviderStatus } from './models/MultimodalTypes.js';

let llm: Pick<LLMService, 'complete'> | undefined;
let resolver: ConvertToolResolver | undefined;

/** Called by the dispatcher when the LLM service becomes ready (undefined = none). */
export function setMultimodalLlm(next: Pick<LLMService, 'complete'> | undefined): void { llm = next; }

/** Called by the dispatcher when the convert resolver is wired. */
export function setMultimodalResolver(next: ConvertToolResolver | undefined): void { resolver = next; }

/** The VLM client over the configured provider, or undefined when none is ready. */
export function getVlmClient(): VlmClient | undefined { return llm ? new LlmVlmClient(llm) : undefined; }

/** Status shown in the admin config screen: can OCR and/or VLM run right now? */
export async function getOcrProviderStatus(): Promise<OcrProviderStatus> {
  const vlm = llm !== undefined;
  const ocr = resolver ? await resolver.hasTool('.png') : false;
  if (!vlm && !ocr) {
    return { state: 'OCR_VLM_NOT_CONFIGURED', detail: 'no OCR convert tool registered and no reachable LLM provider (llm section)' };
  }
  return { state: 'ready', ocr, vlm };
}
