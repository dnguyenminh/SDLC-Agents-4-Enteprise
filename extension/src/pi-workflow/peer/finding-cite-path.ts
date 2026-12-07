/**
 * SA4E-445 vá 4 (P2) — the ABSOLUTE path of a cited file.
 *
 * THE MEASURED DEFECT: `resolveCitedFile` resolves a BARE name only when it is
 * unique (`types.ts` exists in MANY folders ⇒ `null` — ambiguous by design).
 * The finding verification resolved the bare name in a SECOND pass
 * (`resolveSiblingFile` — the folder of the files that DID resolve), but the
 * LINE checks (`checkLineBounds` / `checkLineContent`) did not know about that
 * resolution ⇒ they skipped the citation (`if (!abs) continue`) ⇒
 * `types.ts:9999` (a file with 57 lines) passed as VERIFIED.
 *
 * THE FIX: the line checks resolve the citation through the SAME helper — the
 * direct resolution first, the sibling fallback second. The sibling list is
 * optional ⇒ every existing caller keeps working.
 */
import * as path from 'node:path';
import { resolveCitedFile } from '../../pi-agent/context-retrieval/workspace-path-resolver.js';
import { resolveSiblingFile } from './finding-verify-scan.js';

/**
 * The absolute path of a cited file (the sibling fallback included).
 *
 * @param root - Workspace root (repo root)
 * @param rel - The cited path (absolute-ish, workspace-relative or a bare name)
 * @param siblings - The files that DID resolve (the context of a bare name)
 */
export function resolveCiteAbs(
  root: string, rel: string, siblings: readonly string[] = [],
): string | undefined {
  const direct = resolveCitedFile(root, rel)?.absolute;
  if (direct) return direct;
  const sibling = resolveSiblingFile(root, rel, siblings);
  return sibling ? path.resolve(root, sibling) : undefined;
}
