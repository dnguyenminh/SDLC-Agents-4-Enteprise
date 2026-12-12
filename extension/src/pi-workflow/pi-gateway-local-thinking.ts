/**
 * SA4E-445 JJ22 — thinking compat for LOCAL model servers (llama-server etc.).
 *
 * pi-ai only sends a thinking parameter when `compat.thinkingFormat` is set AND
 * `model.reasoning` is true (openai-completions.js:621-668). `chat-template`
 * with `chatTemplateKwargs` emits ONLY `chat_template_kwargs.enable_thinking`
 * (mapped from `{ $var: 'thinking.enabled' }` to `!!reasoningEffort`), which
 * llama-server honours per request — without the extra `preserve_thinking`
 * kwarg that `qwen-chat-template` would send and some templates reject.
 */

/** The `compat` block registered on local gateway models. */
export interface LocalThinkingCompat {
  thinkingFormat: 'chat-template';
  chatTemplateKwargs: Record<string, unknown>;
}

/** JJ22 compat for local servers: per-request `enable_thinking` toggle. */
export function localThinkingCompat(): LocalThinkingCompat {
  return {
    thinkingFormat: 'chat-template',
    chatTemplateKwargs: { enable_thinking: { $var: 'thinking.enabled' } },
  };
}
