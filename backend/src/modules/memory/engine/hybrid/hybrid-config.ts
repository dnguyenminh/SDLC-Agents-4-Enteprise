/**
 * SA4E-461 Wave 2 / SA4E-459 Wave A - the hybrid-surface feature flag.
 *
 * The flag is the `kbRag.hybridSearchEnabled` setting, editable in the backend
 * admin config screen (PATCH /api/admin/config/kbRag/hybridSearchEnabled,
 * hot-reloaded, no restart). Precedence: env KB_HYBRID_SEARCH_ENABLED
 * (1/true/0/false) > admin value > default (see config/kb-rag/kb-rag-schema.ts).
 * No raw process.env read happens here.
 */
import { getKbRag } from '../../../../config/kb-rag/kb-rag-store.js';

/** The environment variable that overrides (and locks) the setting. */
export const HYBRID_SEARCH_ENV_VAR = 'KB_HYBRID_SEARCH_ENABLED';

/** Is the hybrid search path enabled? Read through the config layer. */
export function isHybridSearchEnabled(): boolean {
  return getKbRag().hybridSearchEnabled;
}
