/**
 * OpenAI provider helpers — message formatting and header construction.
 * Extracted from openai-provider.ts.
 */
import type { LlmToolCall } from "../llm-provider";
import type { McpToolDefinition } from "../mcp-types";

interface LlmMessageBasic { role: string; content: string; toolCallId?: string; }

export function formatMessages(messages: LlmMessageBasic[]): Array<{ role: string; content: string }> {
  return messages.map(m => ({ role: m.role, content: m.content }));
}

export function formatMessagesForTools(messages: LlmMessageBasic[]): any[] {
  return messages.map((msg) => {
    if (msg.role === "tool") {
      return { role: "tool", tool_call_id: msg.toolCallId || "unknown", content: msg.content };
    }
    // Assistant message with tool_calls (from scratchpad)
    if (msg.role === "assistant" && (msg as any).toolCalls) {
      const toolCalls = (msg as any).toolCalls as Array<{ id: string; name: string; arguments: Record<string, unknown> }>;
      return {
        role: "assistant",
        content: null,
        tool_calls: toolCalls.map(tc => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
        })),
      };
    }
    return { role: msg.role, content: msg.content };
  });
}

export function buildHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) { headers["Authorization"] = `Bearer ${apiKey}`; }
  return headers;
}

/** The OpenAI shape of ONE tool call of an answer. */
export interface OpenAiToolCall {
  id: string;
  function: { name: string; arguments: string };
}

/** The shape of an OpenAI chat-completions answer (the tool-call branch). */
export interface ChatCompletionsResponse {
  choices?: Array<{
    message?: { content?: string | null; tool_calls?: OpenAiToolCall[] };
  }>;
}

/** The OpenAI shape of the tools of a request. */
export function formatTools(tools: McpToolDefinition[]): unknown[] {
  return tools.map(t => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.inputSchema },
  }));
}

/** Parse the tool calls of an answer (a malformed argument ⇒ an empty object). */
export function parseToolCalls(toolCalls: OpenAiToolCall[]): LlmToolCall[] {
  return toolCalls.map(tc => {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(tc.function.arguments);
    } catch (parseErr) {
      // Malformed tool call arguments — log and continue with empty args rather than silently failing
      console.warn(`[OpenAIProvider] Failed to parse tool call arguments for '${tc.function.name}': ${(parseErr as Error).message}`);
    }
    return { id: tc.id, name: tc.function.name, arguments: args };
  });
}

/**
 * SA4E-445 Vòng 6.2 (HM0) — the REASONING-OFF toggle of a LOCAL server.
 *
 * LIVE EVIDENCE (SM, `http://127.0.0.1:1234/v1`, model `qwen-text`):
 *   thinking ON  + `max_tokens=64`  ⇒ http 200, finish=length, contentLen=0,
 *                                     reasoningLen=303, 3.070 ms (the budget
 *                                     was eaten by the hidden reasoning);
 *   thinking OFF + `max_tokens=64`  ⇒ http 200, finish=stop,  contentLen=37,
 *                                     reasoningLen=0,    379 ms (8× faster).
 *
 * llama.cpp / LM Studio read `chat_template_kwargs.enable_thinking`; the
 * cloud OpenAI API does NOT know the field ⇒ it is sent ONLY to a local
 * server (a cloud request with an unknown field can be rejected with 400).
 */
export function applyDisableThinking(
  body: Record<string, unknown>, disableThinking: boolean | undefined, isLocal: boolean,
): void {
  if (!disableThinking || !isLocal) return;
  body.chat_template_kwargs = { enable_thinking: false };
}

/**
 * The 4xx statuses that mean "the REQUEST SHAPE was rejected" (SA4E-445
 * Vòng 6.2 — TA fix F4).
 *
 * ONLY these statuses may be retried without the local-only field:
 *   - 400 — the body has an unknown field (`chat_template_kwargs`);
 *   - 404 — the route does not know the field shape;
 *   - 422 — the body is unprocessable (the same shape problem).
 *
 * A 401 (a wrong key) or a 429 (a rate limit) is NEVER retried: the answer
 * would be the same ⇒ the retry only burns a call.
 */
const RETRYABLE_STATUSES = new Set([400, 404, 422]);

/**
 * POST a chat body; a rejected request shape retries ONCE without the
 * local-only fields.
 *
 * The retry exists because a local server that does not know
 * `chat_template_kwargs` answers 400 — the call must still work (the
 * reasoning stays ON, the answer is still produced). A 5xx or a network
 * error is NEVER retried here (the caller owns the fail-open policy).
 */
export async function postChatCompletion(
  apiBase: string, body: Record<string, unknown>, apiKey: string, signal?: AbortSignal,
): Promise<Response> {
  const response = await fetch(`${apiBase}/chat/completions`, {
    method: "POST", headers: buildHeaders(apiKey), body: JSON.stringify(body), signal,
  });
  if (!RETRYABLE_STATUSES.has(response.status) || !body.chat_template_kwargs) return response;
  const retry = { ...body };
  delete retry.chat_template_kwargs;
  return await fetch(`${apiBase}/chat/completions`, {
    method: "POST", headers: buildHeaders(apiKey), body: JSON.stringify(retry), signal,
  });
}
