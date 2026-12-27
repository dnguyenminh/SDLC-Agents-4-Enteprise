/**
 * Generation health holder — bridges the GenerationService lifecycle into the
 * GET /health module map (SA4E-462, TDD §8.2: modules.generation =
 * ready|degraded). The service registers its provider at construction; the
 * health route reads through this module so no module-registry coupling is
 * added to the generation pipeline itself.
 */
export type GenerationHealth = { status: 'ready' | 'degraded'; reason: string | null };

let provider: (() => Promise<GenerationHealth>) | null = null;

/** Register the health provider (called by the route wiring). */
export function setGenerationHealthProvider(fn: (() => Promise<GenerationHealth>) | null): void {
  provider = fn;
}

/** Read the generation module health — degraded when no provider is wired. */
export async function generationHealth(): Promise<GenerationHealth> {
  if (!provider) return { status: 'degraded', reason: 'GENERATION_NOT_WIRED' };
  try {
    return await provider();
  } catch (err) {
    return { status: 'degraded', reason: err instanceof Error ? err.message.slice(0, 64) : 'HEALTH_CHECK_FAILED' };
  }
}
