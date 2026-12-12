/**
 * SA4E: capability tags + the router option/result shapes.
 * Resolves optimal model IDs based on agent capability tags, pattern matching,
 * explicit overrides, or safe fallbacks.
 */
export type ModelCapability = 'vision' | 'code' | 'reasoning' | 'fast' | 'audio' | 'default';

export interface ResolveModelOptions {
  requiredCapability?: ModelCapability;
  explicitModel?: string;
  fallbackModel?: string;
  availableModels?: string[];
}

export interface ResolveModelResult {
  modelId: string;
  resolvedCapability?: ModelCapability;
  source: 'explicit' | 'capability' | 'fallback';
}
