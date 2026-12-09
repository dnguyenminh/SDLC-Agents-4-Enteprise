/**
 * Chat Panel Model Catalog — KSA-237 (static half).
 *
 * The per-provider model list shown in the Chat Panel model dropdown, and the
 * default model id per provider. Split out of `chat-models.ts` so that file
 * stays inside the repo size gate (≤ 200 lines / ≤ 20 SLOC per function).
 *
 * The dynamic half (the live gateway `/v1/models` fetch) lives in
 * `chat-models-gateway.ts`; `chat-models.ts` re-exports both.
 */

import type { ChatModelEntry } from "./message-protocol";

/** Provider id as stored in sdlcAgents.llmProvider */
export type ChatProvider = "anthropic" | "openai" | "ollama" | "onnx" | "lmstudio" | "openrouter";

/** Default model id per provider (used when no override is configured). */
export const DEFAULT_MODELS: Record<string, string> = {
  anthropic: "claude-sonnet-4-20250514",
  kiro: "auto",
  openai: "gpt-4o",
  ollama: "llama3.1",
  onnx: "phi-3-mini",
  lmstudio: "local-model",
  openrouter: "anthropic/claude-sonnet-4",
};

/** Available models per provider — static catalog (fallback when gateway is unreachable). */
export const AVAILABLE_MODELS: Record<string, ChatModelEntry[]> = {
  kiro: [
    { id: "auto", name: "Auto" },
    { id: "claude-opus-4-8", name: "Claude Opus 4.8", rateMultiplier: 2.2 },
    { id: "claude-opus-4-7", name: "Claude Opus 4.7", rateMultiplier: 2.2 },
    { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", rateMultiplier: 1.3 },
    { id: "claude-sonnet-4-5-20250929", name: "Claude Sonnet 4.5", rateMultiplier: 1.3 },
    { id: "claude-sonnet-4-20250514", name: "Claude Sonnet 4", rateMultiplier: 1.3 },
    { id: "claude-haiku-4-5-20251001", name: "Claude Haiku 4.5", rateMultiplier: 0.4 },
    { id: "deepseek-v3-2", name: "Deepseek v3.2", rateMultiplier: 0.25 },
    { id: "minimax-m2-5", name: "MiniMax M2.5", rateMultiplier: 0.25 },
  ],
  anthropic: [
    { id: "claude-opus-4-8", name: "Claude Opus 4.8", rateMultiplier: 2.2 },
    { id: "claude-opus-4-7", name: "Claude Opus 4.7", rateMultiplier: 2.2 },
    { id: "claude-opus-4-6", name: "Claude Opus 4.6", rateMultiplier: 2.2 },
    { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", rateMultiplier: 1.3 },
    { id: "claude-sonnet-4-5-20250929", name: "Claude Sonnet 4.5", rateMultiplier: 1.3 },
    { id: "claude-sonnet-4-20250514", name: "Claude Sonnet 4", rateMultiplier: 1.3 },
    { id: "claude-haiku-4-5-20251001", name: "Claude Haiku 4.5", rateMultiplier: 0.4 },
    { id: "deepseek-v3-2", name: "Deepseek v3.2", rateMultiplier: 0.25 },
    { id: "minimax-m2-5", name: "MiniMax M2.5", rateMultiplier: 0.25 },
  ],
  openai: [
    { id: "gpt-4o", name: "GPT-4o" },
    { id: "gpt-4o-mini", name: "GPT-4o Mini" },
    { id: "gpt-4-turbo", name: "GPT-4 Turbo" },
    { id: "o1", name: "o1" },
    { id: "o1-mini", name: "o1 Mini" },
    { id: "o3", name: "o3" },
    { id: "o3-mini", name: "o3 Mini" },
    { id: "o4-mini", name: "o4 Mini" },
  ],
  ollama: [
    { id: "llama3.1", name: "Llama 3.1" },
    { id: "llama3.2", name: "Llama 3.2" },
    { id: "codellama", name: "Code Llama" },
    { id: "mistral", name: "Mistral" },
    { id: "mixtral", name: "Mixtral" },
    { id: "deepseek-coder-v2", name: "DeepSeek Coder v2" },
    { id: "qwen2.5-coder", name: "Qwen 2.5 Coder" },
  ],
  onnx: [
    { id: "phi-3-mini", name: "Phi-3 Mini (3.8B)" },
    { id: "smollm2-360m", name: "SmolLM2 (360M)" },
  ],
  lmstudio: [
    { id: "local-model", name: "Local Model (auto-detect)" },
    { id: "qwen2.5-coder-32b", name: "Qwen 2.5 Coder 32B" },
    { id: "deepseek-coder-v2-lite", name: "DeepSeek Coder V2 Lite" },
    { id: "codellama-34b", name: "Code Llama 34B" },
    { id: "mistral-7b", name: "Mistral 7B" },
    { id: "llama-3.1-8b", name: "Llama 3.1 8B" },
    { id: "phi-3-medium", name: "Phi-3 Medium (14B)" },
  ],
  openrouter: [
    { id: "anthropic/claude-sonnet-4", name: "Claude Sonnet 4" },
    { id: "anthropic/claude-opus-4", name: "Claude Opus 4" },
    { id: "anthropic/claude-haiku-4", name: "Claude Haiku 4" },
    { id: "openai/gpt-4o", name: "GPT-4o" },
    { id: "openai/o3", name: "o3" },
    { id: "openai/o4-mini", name: "o4 Mini" },
    { id: "google/gemini-2.5-pro", name: "Gemini 2.5 Pro" },
    { id: "google/gemini-2.5-flash", name: "Gemini 2.5 Flash" },
    { id: "deepseek/deepseek-r1", name: "DeepSeek R1" },
    { id: "deepseek/deepseek-v3", name: "DeepSeek V3" },
    { id: "meta-llama/llama-4-maverick", name: "Llama 4 Maverick" },
    { id: "qwen/qwen3-235b", name: "Qwen3 235B" },
  ],
};
