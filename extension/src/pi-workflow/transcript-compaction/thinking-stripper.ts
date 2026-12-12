/**
 * Pure transform stripping historical thinking blocks from assistant messages
 * before feeding transcripts into LLM context prompts.
 *
 * Keeps wire-visible text and toolCall blocks intact while shedding thousands
 * of stale reasoning tokens that exhaust context and output headroom.
 */
import type { Message } from '@earendil-works/pi-ai';

export interface ThinkingStripResult {
  messages: Message[];
  strippedCount: number;
}

function stripAssistantThinking(msg: Message): { msg: Message; count: number } {
  if ((msg as { role?: unknown }).role !== 'assistant') return { msg, count: 0 };
  const content = (msg as { content?: unknown }).content;
  if (!Array.isArray(content)) return { msg, count: 0 };

  let count = 0;
  const filtered = content.filter((b) => {
    const isThinking = (b as { type?: unknown })?.type === 'thinking';
    if (isThinking) count++;
    return !isThinking;
  });

  if (count === 0) return { msg, count: 0 };
  const finalContent = filtered.length > 0 ? filtered : [{ type: 'text', text: '' }];
  return { msg: { ...msg, content: finalContent } as Message, count };
}

/**
 * Strips `{ type: 'thinking' }` blocks from all assistant messages in the transcript.
 * Non-assistant messages and assistant messages without thinking blocks remain untouched.
 * Falls back to an empty text block if an assistant message only had thinking blocks.
 */
export function stripHistoricalThinkingWithCount(
  messages: ReadonlyArray<Message>
): ThinkingStripResult {
  let strippedCount = 0;
  const out = messages.map((msg) => {
    const res = stripAssistantThinking(msg);
    strippedCount += res.count;
    return res.msg;
  });
  return { messages: out, strippedCount };
}

/**
 * Returns a new transcript with all assistant thinking blocks removed.
 */
export function stripHistoricalThinking(messages: ReadonlyArray<Message>): Message[] {
  return stripHistoricalThinkingWithCount(messages).messages;
}
