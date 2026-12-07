/**
 * SA4E-424 — the working-tree fingerprint probe (16K Doc §12 + §13, AC #14).
 *
 * Split out of `staged-patch.ts` (BR-18 file-size split: every file stays
 * inside the 200-line budget). The function is re-exported from
 * `staged-patch.ts`, so the public import path never changes.
 */
import { sha256Hex, type PatchIo } from './patch-protocol.js';

/**
 * Tree integrity probe (AC #14): deterministic fingerprint of the guarded
 * workspace files — unchanged fingerprint ⇔ unchanged working tree.
 */
export async function workingTreeFingerprint(io: Pick<PatchIo, 'readContent'>, files: string[]): Promise<string> {
  const parts: string[] = [];
  for (const f of files.slice().sort()) {
    let hash = 'MISSING';
    try {
      hash = sha256Hex(await io.readContent(f));
    } catch {
      hash = 'MISSING'; // unreadable == missing for fingerprint purposes (probe, not a user operation)
    }
    parts.push(`${f}:${hash}`);
  }
  return sha256Hex(parts.join('\n'));
}
