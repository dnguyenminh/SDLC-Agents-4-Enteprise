/**
 * SA4E-445 — the bounded listing of the code files under a directory.
 *
 * SA4E-445 MỤC 2a: the RULE now lives in `delegation-scope-files.ts` so the
 * ESTIMATE and the SPLIT share ONE source of truth — the `generated/` folder
 * and the `*.d.ts` declaration files are excluded from BOTH. The public
 * import path (`delegation-estimate-files.js` → `listCodeFiles`) is UNCHANGED.
 */
export { listScopeCodeFiles as listCodeFiles } from './delegation-scope-files.js';
