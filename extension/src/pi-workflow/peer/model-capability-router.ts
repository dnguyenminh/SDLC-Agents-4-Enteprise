/**
 * SA4E: Smart Capability-Based Model Router (Heterogeneous Multi-Agent Swarm).
 * Resolves optimal model IDs based on agent capability tags, pattern matching,
 * explicit overrides, or safe fallbacks.
 */
import { resolveModelFor } from './model-capability-resolver.js';
import type { ModelCapability, ResolveModelOptions, ResolveModelResult } from './model-capability-types.js';

export type { ModelCapability, ResolveModelOptions, ResolveModelResult } from './model-capability-types.js';
export {
  CAPABILITY_MARKERS,
  MODEL_CAPABILITIES,
  detectCapabilities,
  modelMatchesCapability,
} from './model-capability-markers.js';

export class ModelCapabilityRegistry {
  private static instance: ModelCapabilityRegistry = new ModelCapabilityRegistry();
  private registeredModels: Map<ModelCapability, string> = new Map();
  private availableModels: string[] = [];

  static getInstance(): ModelCapabilityRegistry {
    return this.instance;
  }

  static resolveModel(options: ResolveModelOptions): ResolveModelResult {
    return this.instance.resolveModel(options);
  }

  static registerCapability(capability: ModelCapability, modelId: string): void {
    this.instance.registerCapability(capability, modelId);
  }

  static setAvailableModels(models: string[]): void {
    this.instance.setAvailableModels(models);
  }

  static clear(): void {
    this.instance.clear();
  }

  registerCapability(capability: ModelCapability, modelId: string): void {
    this.registeredModels.set(capability, modelId.trim());
  }

  registerCapabilityModel(capability: ModelCapability, modelId: string): void {
    this.registerCapability(capability, modelId);
  }

  getRegisteredModel(capability: ModelCapability): string | undefined {
    return this.registeredModels.get(capability);
  }

  unregisterCapability(capability: ModelCapability): void {
    this.registeredModels.delete(capability);
  }

  setAvailableModels(models: string[]): void {
    this.availableModels = models.map((m) => m.trim()).filter((m) => m.length > 0);
  }

  getAvailableModels(): string[] {
    return [...this.availableModels];
  }

  clear(): void {
    this.registeredModels.clear();
    this.availableModels = [];
  }

  resolveModel(options: ResolveModelOptions): ResolveModelResult {
    return resolveModelFor(this.registeredModels, this.availableModels, options);
  }
}

export const defaultModelCapabilityRegistry = ModelCapabilityRegistry.getInstance();
