/**
 * SA4E-479 — ProdOptIn: effective value of the kbRag key `allowUiProdMigrations` (TDD D9).
 * Explicit env/admin value wins; otherwise default = NOT production (ON for dev/UAT, OFF for prod).
 */
import { getKbRagResolution } from '../../../../../config/kb-rag/kb-rag-store.js';
import { ConsoleError } from '../models/ConsoleError.js';

/** The kbRag key name. */
export const PROD_OPT_IN_KEY = 'allowUiProdMigrations';

/** Minimal resolution shape used here (eases testing). */
export interface OptInResolution {
  values: Record<string, unknown>;
  meta: Record<string, { source: string }>;
}

/**
 * Effective opt-in for UI migrations on the given target.
 * @throws ConsoleError SETTING_UNREADABLE when the setting cannot be read (fail-closed, BR-03)
 */
export function isUiMigrationAllowed(
  isProduction: boolean,
  read: () => OptInResolution = () => getKbRagResolution() as unknown as OptInResolution,
): boolean {
  let res: OptInResolution;
  try {
    res = read();
  } catch (err) {
    throw new ConsoleError('SETTING_UNREADABLE', 'cannot read allowUiProdMigrations', { cause: (err as Error).message });
  }
  const source = res.meta?.[PROD_OPT_IN_KEY]?.source;
  if (source === undefined) throw new ConsoleError('SETTING_UNREADABLE', 'allowUiProdMigrations is not resolved');
  return source !== 'default' ? res.values[PROD_OPT_IN_KEY] === true : !isProduction;
}
