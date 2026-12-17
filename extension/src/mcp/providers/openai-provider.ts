/**
 * OpenAIProvider — KSA-210. LLM provider using OpenAI Chat Completions API via fetch().
 * Extends BaseLlmProvider for shared availability check and streaming.
 */
import type { LlmMessage, LlmOptions, LlmResponse, LlmToolCall } from "../llm-provider";
import type { McpToolDefinition } from "../mcp-types";
import { BaseLlmProvider } from "./BaseLlmProvider";
import {
  formatMessages, formatMessagesForTools, buildHeaders, applyDisableThinking, postChatCompletion,
  formatTools, parseToolCalls, type ChatCompletionsResponse,
} from "./openai-helpers";
import { validateProviderBaseUrl } from "./provider-url-policy";
import { fetchFirstModelId, detectLocalContextWindow } from "./openai-model-detect";
import { isLocalLlmBase } from "./openai-local-host";
import { debugLog } from "../../debug-logger";

const OPENAI_SECRET_KEY = "sdlcAgents.openaiApiKey";
const DEFAULT_MODEL = "gpt-4o";
const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_API_BASE = "https://api.openai.com/v1";

export class OpenAIProvider extends BaseLlmProvider {
  readonly type = "openai" as const;
  private readonly getApiKey: () => Promise<string | undefined>;
  private readonly apiBase: string;
  private readonly defaultModel: string;
  private detectedModel: string | undefined;

  constructor(getApiKey: () => Promise<string | undefined>, baseUrl?: string, defaultModel?: string) {
    super();
    this.getApiKey = getApiKey;
    // SEC-324-01: validate baseUrl once, fail closed (SSRF + key exfiltration).
    this.apiBase = validateProviderBaseUrl((baseUrl || DEFAULT_API_BASE).replace(/\/$/, ""));
    this.defaultModel = defaultModel || DEFAULT_MODEL;
    // Context window: a LOCAL server (LM Studio) starts at 0 (not-yet-detected — the async
    // probe / resolver chain supplies it; SA4E-370). A cloud OpenAI-compatible host (NVIDIA
    // NIM) is 128000 — the predicate is the HOST (isLocalLlmBase), NOT isLocalServer().
    this.contextWindowTokens = isLocalLlmBase(this.apiBase) ? 0 : 128000;
  }

  /** Resolve the effective model: prefer explicit override, then configured default,
   *  then auto-detect the first loaded model from the local server (LM Studio). */
  private async resolveModel(modelOverride?: string): Promise<string> {
    if (modelOverride) { return modelOverride; }
    const explicit = this.defaultModel;
    if (explicit && explicit !== "local-model") { return explicit; }
    if (this.isLocalServer()) {
      const detected = await this.detectFirstModel();
      if (detected) { return detected; }
    }
    return explicit || DEFAULT_MODEL;
  }

  /** Detect the first loaded model id from the local server /v1/models endpoint. */
  private async detectFirstModel(): Promise<string | undefined> {
    const detected = await fetchFirstModelId(this.apiBase, this.detectedModel);
    if (detected) { this.detectedModel = detected; }
    return detected;
  }

  /** Detect context window from /v1/models endpoint (LM Studio / local servers) */
  async detectContextWindow(): Promise<void> {
    // SA4E-454 dogfood: only a LOCAL host is probed (a cloud endpoint has no unauth /models call).
    if (!isLocalLlmBase(this.apiBase)) return; // Cloud providers have known limits
    const ctx = await detectLocalContextWindow(this.apiBase, this.defaultModel);
    if (ctx !== undefined) { this.contextWindowTokens = ctx; }
  }

  async chat(messages: LlmMessage[], options?: LlmOptions): Promise<string> {
    const apiKey = await this.requireApiKey();
    const body = await this.buildChatBody(messages, options, false);
    const response = await postChatCompletion(this.apiBase, body, apiKey, options?.signal);
    if (!response.ok) {
      throw new Error(`OpenAI API error ${response.status}: ${await response.text().catch(() => "Unknown")}`);
    }
    const data = await response.json() as {
      choices?: Array<{ finish_reason?: string; message?: { content?: string | null; reasoning_content?: string | null } }>;
    };
    const choice = data.choices?.[0];
    const content = choice?.message?.content;
    if (!content) { // SA4E-454 hotfix: a reasoning model that exhausts max_tokens returns content=null (finish_reason=length) — log WHY.
      debugLog(`[OpenAIProvider] chat() empty content (finish_reason=${choice?.finish_reason ?? 'unknown'}, reasoning_len=${choice?.message?.reasoning_content?.length ?? 0}, max_tokens=${body.max_tokens})`);
    }
    return content || "";
  }

  async *chatStream(messages: LlmMessage[], options?: LlmOptions): AsyncGenerator<string> {
    const apiKey = await this.requireApiKey();
    const body = await this.buildChatBody(messages, options, true);
    const response = await postChatCompletion(this.apiBase, body, apiKey, options?.signal);
    if (!response.ok) {
      throw new Error(`OpenAI API error ${response.status}: ${await response.text().catch(() => "Unknown")}`);
    }
    yield* this.readStream(response, (parsed) => {
      return parsed.choices?.[0]?.delta?.content || null;
    });
  }

  async chatWithTools(messages: LlmMessage[], tools: McpToolDefinition[], options?: LlmOptions): Promise<LlmResponse> {
    const apiKey = await this.requireApiKey();
    const body = await this.buildToolsBody(messages, tools, options);
    const response = await postChatCompletion(this.apiBase, body, apiKey, options?.signal);
    if (!response.ok) {
      throw new Error(`OpenAI API error ${response.status}: ${await response.text().catch(() => "Unknown")}`);
    }
    const data = await response.json() as ChatCompletionsResponse;
    const toolCalls = data.choices?.[0]?.message?.tool_calls;
    if (toolCalls && toolCalls.length > 0) {
      return { type: "tool_use", toolCalls: parseToolCalls(toolCalls) };
    }
    return { type: "text", text: data.choices?.[0]?.message?.content || "" };
  }

  /** The body of the TOOLS path — the reasoning-off flag reaches it too (TA fix F5: a local model burning its budget on `<think>` must get the flag here as well). */
  private async buildToolsBody(messages: LlmMessage[], tools: McpToolDefinition[], options?: LlmOptions): Promise<Record<string, unknown>> {
    const body: Record<string, unknown> = {
      model: await this.resolveModel(options?.model),
      messages: formatMessagesForTools(messages),
      max_tokens: options?.maxTokens || DEFAULT_MAX_TOKENS,
      tools: formatTools(tools),
    };
    if (options?.temperature !== undefined) { body.temperature = options.temperature; }
    applyDisableThinking(body, options?.disableThinking, isLocalLlmBase(this.apiBase));
    return body;
  }

  dispose(): void { /* stateless */ }

  // --- Template Method hooks ---

  protected async isConfigured(): Promise<boolean> {
    const key = await this.getApiKey();
    return !!(key || this.apiBase !== DEFAULT_API_BASE);
  }

  protected getHealthCheckUrl(): string {
    const isLocal = this.isLocalServer();
    return isLocal ? `${this.apiBase}/models` : `${this.apiBase}/chat/completions`;
  }

  protected async getHealthCheckRequest() {
    // Attach Authorization when an API key is configured. Many self-hosted
    // OpenAI-compatible gateways (LiteLLM, OmniRoute, vLLM behind auth) require
    // a bearer token even on GET /v1/models, and would otherwise return 401.
    const apiKey = await this.getApiKey();
    if (this.isLocalServer()) {
      return { method: "GET", headers: buildHeaders(apiKey || "") };
    }
    return {
      method: "POST",
      headers: buildHeaders(apiKey || ""),
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: "hi" }],
        max_tokens: 1,
      }),
    };
  }

  protected isHealthyStatus(status: number): boolean {
    // 200 = OK. 401/403 mean the server is reachable but the credentials are
    // rejected — that is an auth problem, not an unreachable endpoint, so we
    // still consider the provider "available". 429 = rate limited but alive.
    return status === 200 || status === 401 || status === 403 || status === 429;
  }

  // --- Private helpers ---

  private isLocalServer(): boolean {
    return this.apiBase !== DEFAULT_API_BASE;
  }

  private async buildChatBody(messages: LlmMessage[], options: LlmOptions | undefined, stream: boolean): Promise<Record<string, unknown>> {
    const body: Record<string, unknown> = {
      model: await this.resolveModel(options?.model),
      messages: formatMessages(messages),
      max_tokens: options?.maxTokens || DEFAULT_MAX_TOKENS,
      stream,
    };
    if (options?.temperature !== undefined) { body.temperature = options.temperature; }
    // SA4E-445 Vòng 6.2 (HM0): the reasoning-off flag reaches a LOCAL server
    // only (the cloud API does not know `chat_template_kwargs`).
    // SA4E-445 Vòng 6.2 (TA fix F3): the LOCAL predicate is the HOST (loopback
    // / RFC1918 / `*.local` / a bare LAN name) — NOT `isLocalServer()` (that
    // one decides the context window and must not change).
    applyDisableThinking(body, options?.disableThinking, isLocalLlmBase(this.apiBase));
    return body;
  }

  private async requireApiKey(): Promise<string> {
    const key = await this.getApiKey();
    if (!key && this.apiBase === DEFAULT_API_BASE) {
      throw new Error("OpenAI API key not configured.");
    }
    return key || "";
  }
}
