/**
 * JJ34 — canonicalise a tool path to the REAL on-disk name (letter case).
 *
 * NTFS is case-insensitive, so `expressionParser.ts` resolves to the real
 * `ExpressionParser.ts`. Without this the wrong-case string flows into the
 * evidence ledger, verified-findings.json and the report — a path that does
 * NOT exist on Linux/CI/git. `fs.realpathSync.native` returns the true name;
 * on a case-sensitive FS a wrong-case path simply does not exist, so the
 * lookup fails and the input is returned unchanged (Linux CI stays green).
 *
 * Only workspace-relative paths are touched: absolute paths are left to
 * `sanitizeToolPath` so existing absolute-path callers are unaffected.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Forward-slashed workspace-relative form of `abs`, or undefined when outside. */
function toWorkspaceRelative(workspaceRoot: string, abs: string): string | undefined {
  const rel = path.relative(workspaceRoot, abs);
  if (rel === '') return '';
  if (rel.startsWith('..') || path.isAbsolute(rel)) return undefined;
  return rel.replace(/\\/g, '/');
}

/**
 * The real on-disk path (case-corrected) when it exists, else `raw` unchanged.
 * Never throws; a missing path or a case-sensitive FS returns `raw`.
 */
export function canonicalizePathCase(workspaceRoot: string, raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || path.isAbsolute(trimmed)) return raw;
  try {
    const abs = path.resolve(workspaceRoot, trimmed);
    if (!fs.existsSync(abs)) return raw;
    const rel = toWorkspaceRelative(workspaceRoot, fs.realpathSync.native(abs));
    return rel === undefined || rel === '' ? raw : rel;
  } catch {
    return raw;
  }
}

/**
 * Per-call canonicalisation + the "path normalized to …" hint.
 *
 * `normalize` returns the case-corrected path and remembers when the letter
 * case actually changed; `hintFor` then yields a one-line note for the tool
 * result (and forgets it, so the hint is emitted at most once per call).
 */
export class PathCaseTracker {
  private readonly changed = new Map<string, string>();

  constructor(private readonly workspaceRoot: string) {}

  /** Case-correct a tool input path; remember the real name when it differs. */
  normalize(raw: string, toolCallId: string): string {
    const canonical = canonicalizePathCase(this.workspaceRoot, raw);
    if (canonical !== raw.trim()) this.changed.set(toolCallId, canonical);
    return canonical;
  }

  /** A one-line "path normalized" hint for a successful result, or undefined. */
  hintFor(toolCallId: string): string | undefined {
    const canonical = this.changed.get(toolCallId);
    if (!canonical) return undefined;
    this.changed.delete(toolCallId);
    return `\n\n[HINT] path normalized to ${canonical} (letter case corrected to the real on-disk name).`;
  }
}