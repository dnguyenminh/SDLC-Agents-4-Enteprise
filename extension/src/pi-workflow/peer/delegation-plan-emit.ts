/**
 * B4 — surfaces the ASCII delegation plan to the user BEFORE any worker spawns.
 */
import { logger } from '../../logger.js';

/** Optional callbacks of {@link autoDelegateLargeTask}. */
export interface AutoDelegateHooks {
  /** Receives the full ASCII plan (one call, before the first spawn). */
  onPlan?: (planText: string) => void;
}

/**
 * Call `hooks.onPlan` with the plan text. A failing UI callback must not block
 * delegation, but the failure is logged (never swallowed silently).
 * @param hooks - Caller-supplied hooks (may be undefined)
 * @param planText - ASCII plan summary
 */
export function emitPlan(hooks: AutoDelegateHooks | undefined, planText: string): void {
  try {
    hooks?.onPlan?.(planText);
  } catch (err) {
    logger.warn('auto-delegate onPlan failed', { error: err instanceof Error ? err.message : String(err) });
  }
}
