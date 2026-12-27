/**
 * SA4E-473 — VLM seam: describes an image through the LLM provider the user configured (LLMService,
 * `llm` config section). A text-only/unreachable provider surfaces its error — nothing is invented.
 */
import type { LLMService } from '../../llm/LLMService.js';

/** Sentinel the model answers when the image holds neither text nor anything describable. */
export const VLM_NO_CONTENT = 'NO_CONTENT';

const SYSTEM_PROMPT = 'You extract text from images for a knowledge base. Transcribe every piece of visible text verbatim, '
  + 'then describe diagrams or tables in plain markdown. Never add information that is not in the image. '
  + `If the image has no text and nothing describable, answer exactly ${VLM_NO_CONTENT}.`;

/** Describes one image; returns the text ('' when the model reports no content). */
export interface VlmClient {
  describe(image: Buffer, mediaType: string): Promise<string>;
}

/** VlmClient over the shared LLMService (provider/model/baseUrl come from the llm config). */
export class LlmVlmClient implements VlmClient {
  constructor(private readonly llm: Pick<LLMService, 'complete'>) {}

  /** @throws the provider error (unreachable, 4xx for a model without vision, ...) — never swallowed */
  async describe(image: Buffer, mediaType: string): Promise<string> {
    const res = await this.llm.complete([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: 'Extract the text of this image.', images: [image.toString('base64')], imageMediaType: mediaType },
    ]);
    const text = (res.content ?? '').trim();
    return text === VLM_NO_CONTENT ? '' : text;
  }
}
