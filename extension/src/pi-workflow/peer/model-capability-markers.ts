/**
 * SA4E: the capability markers of the Smart Capability-Based Model Router
 * (Heterogeneous Multi-Agent Swarm) plus the model-id matching helpers.
 */
import type { ModelCapability } from './model-capability-types.js';

export const MODEL_CAPABILITIES: readonly ModelCapability[] = [
  'vision',
  'code',
  'reasoning',
  'fast',
  'audio',
  'default',
] as const;

export const CAPABILITY_MARKERS: Record<Exclude<ModelCapability, 'default'>, readonly string[]> = {
  vision: [
    'vl', 'vision', '4o', 'claude-3-5-sonnet', 'gemini-1.5-pro',
    'llava', 'bakllava', 'moondream', 'pixtral', 'minicpm-v', 'llama-3.2-vision',
    'cogvlm', 'idefics', 'florence',
  ],
  code: [
    'coder', 'qwen2.5-coder', 'claude-3-7-sonnet', 'deepseek-coder',
    'codellama', 'starcoder', 'code',
  ],
  reasoning: [
    'r1', 'reasoning', 'claude-3-7-sonnet', 'o1', 'o3', 'deepseek-r1', 'qwq',
  ],
  fast: [
    'haiku', 'flash', 'mini', '7b', '8b', 'turbo', 'small', 'instant',
  ],
  audio: [
    'whisper', 'audio', 'speech', 'tts', 'stt', 'voxta',
  ],
};

export function modelMatchesCapability(modelId: string | undefined, capability: ModelCapability): boolean {
  if (!modelId) return false;
  if (capability === 'default') return true;
  const id = modelId.toLowerCase();
  const markers = CAPABILITY_MARKERS[capability];
  if (!markers) return false;
  return markers.some((marker) => id.includes(marker));
}

export function detectCapabilities(modelId: string | undefined): ModelCapability[] {
  if (!modelId) return [];
  const caps: ModelCapability[] = [];
  for (const cap of Object.keys(CAPABILITY_MARKERS) as Array<Exclude<ModelCapability, 'default'>>) {
    if (modelMatchesCapability(modelId, cap)) {
      caps.push(cap);
    }
  }
  return caps;
}
