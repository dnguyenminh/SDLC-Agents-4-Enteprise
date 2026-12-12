/**
 * SA4E: the resolution rules of the Smart Capability-Based Model Router.
 * Rule 1 — explicit model override; Rule 2 — capability mapping / candidate
 * pool; Rule 3 — safe fallback to the parent session model.
 */
import { logger } from '../../logger.js';
import { detectCapabilities, modelMatchesCapability } from './model-capability-markers.js';
import type { ModelCapability, ResolveModelOptions, ResolveModelResult } from './model-capability-types.js';

/** Resolve the optimal model id for the requested capability. */
export function resolveModelFor(
  registeredModels: Map<ModelCapability, string>,
  availableModels: string[],
  options: ResolveModelOptions,
): ResolveModelResult {
  const explicit = resolveExplicit(options);
  if (explicit) return explicit;
  const capability = resolveCapability(registeredModels, availableModels, options);
  if (capability) return capability;
  return resolveFallback(options);
}

/** Rule 1: explicit model override takes highest precedence. */
export function resolveExplicit(options: ResolveModelOptions): ResolveModelResult | undefined {
  const { requiredCapability, explicitModel } = options;
  if (typeof explicitModel !== 'string' || explicitModel.trim().length === 0) return undefined;
  const trimmed = explicitModel.trim();
  return {
    modelId: trimmed,
    resolvedCapability: requiredCapability ?? detectCapabilities(trimmed)[0],
    source: 'explicit',
  };
}

/** Rule 2: the capability mapping first, then the candidate pool. */
export function resolveCapability(
  registeredModels: Map<ModelCapability, string>,
  availableModels: string[],
  options: ResolveModelOptions,
): ResolveModelResult | undefined {
  const { requiredCapability, availableModels: poolOverride } = options;
  if (!requiredCapability) return undefined;
  if (requiredCapability === 'default') {
    return resolveRegisteredCapability(registeredModels, 'default');
  }
  const registered = resolveRegisteredCapability(registeredModels, requiredCapability);
  if (registered) return registered;
  const pool = poolOverride && poolOverride.length > 0 ? poolOverride : availableModels;
  return resolvePoolCapability(pool, requiredCapability);
}

/** Rule 2a: the model registered for the required capability. */
export function resolveRegisteredCapability(
  registeredModels: Map<ModelCapability, string>,
  requiredCapability: ModelCapability,
): ResolveModelResult | undefined {
  const registered = registeredModels.get(requiredCapability);
  if (!registered) return undefined;
  return { modelId: registered, resolvedCapability: requiredCapability, source: 'capability' };
}

/** Rule 2b: the first candidate model whose id matches the required capability. */
export function resolvePoolCapability(
  pool: string[],
  requiredCapability: ModelCapability,
): ResolveModelResult | undefined {
  const matched = pool.find((m) => modelMatchesCapability(m, requiredCapability));
  if (!matched) return undefined;
  return { modelId: matched, resolvedCapability: requiredCapability, source: 'capability' };
}

/** Rule 3: safe fallback to parent session model. */
export function resolveFallback(options: ResolveModelOptions): ResolveModelResult {
  const { requiredCapability, fallbackModel } = options;
  if (requiredCapability) {
    logger?.warn?.(
      'ModelCapabilityRegistry: capability not resolved, falling back to safe model',
      { requiredCapability, fallbackModel }
    );
  }

  const safeFallback = (fallbackModel && fallbackModel.trim().length > 0)
    ? fallbackModel.trim()
    : 'auto';

  return {
    modelId: safeFallback,
    resolvedCapability: undefined,
    source: 'fallback',
  };
}
