/**
 * SA4E-481: Thin git branch/worktree ref resolver for Extension pass-through.
 * Mirrors backend normalizeRefName() (ADR-01). Uses shell: false and 2s timeout (SEC-06).
 * Returns undefined on detached HEAD, non-git workspace, missing git CLI, or timeout.
 */
import { execFile } from "child_process";

export const GIT_REF_TIMEOUT_MS = 2000;
export const MAX_REF_NAME_LENGTH = 255;

const INVALID_REF_PATTERN = /^-|\/$|\.lock$|@\{|\.\.|[\x00-\x1f\x7f ~^:?*[\\]/;

export const REF_SCOPED_TOOLS = new Set<string>([
  "mem_ingest",
  "mem_ingest_file",
  "kb_batch_index",
  "mem_search",
  "mem_generate",
]);

export type ExecGitFn = (
  cmd: string,
  args: string[],
  opts: { cwd?: string; timeout: number; shell: false; encoding: "utf8" }
) => Promise<string>;

export interface AncestorEvidence {
  mergeCheck: "ancestor";
  mergeCommitSha: string | null;
  checkedAt: string;
}

function defaultExecGit(
  cmd: string,
  args: string[],
  opts: { cwd?: string; timeout: number; shell: false; encoding: "utf8" }
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, opts, (err, stdout) => {
      if (err) { reject(err); return; }
      resolve(typeof stdout === "string" ? stdout : String(stdout ?? ""));
    });
  });
}

function stripHeadsPrefix(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith("refs/heads/")
    ? trimmed.slice("refs/heads/".length)
    : trimmed;
}

/** Normalize git ref name identically to backend normalizeRefName(); returns null if empty/invalid. */
export function normalizeRefName(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") { return null; }
  const normalized = stripHeadsPrefix(raw);
  if (!normalized || normalized.length > MAX_REF_NAME_LENGTH) { return null; }
  if (INVALID_REF_PATTERN.test(normalized)) { return null; }
  return normalized;
}

/** Resolve active git branch/worktree ref name; returns undefined on detached HEAD or error. */
export async function resolveActiveRef(
  cwd?: string,
  execFn: ExecGitFn = defaultExecGit
): Promise<string | undefined> {
  try {
    const out = await execFn("git", ["symbolic-ref", "--quiet", "HEAD"], {
      cwd,
      timeout: GIT_REF_TIMEOUT_MS,
      shell: false,
      encoding: "utf8",
    });
    const normalized = normalizeRefName(out);
    return normalized ?? undefined;
  } catch {
    return undefined;
  }
}

/** Check optional Tier-2 ancestor merge evidence via git merge-base --is-ancestor. */
export async function checkAncestorEvidence(
  refName: string,
  targetBranch = "main",
  cwd?: string,
  execFn: ExecGitFn = defaultExecGit
): Promise<AncestorEvidence | undefined> {
  const ref = normalizeRefName(refName);
  const target = normalizeRefName(targetBranch);
  if (!ref || !target) { return undefined; }
  try {
    await execFn("git", ["merge-base", "--is-ancestor", "--", ref, target], {
      cwd, timeout: GIT_REF_TIMEOUT_MS, shell: false, encoding: "utf8",
    });
    const shaOut = await execFn("git", ["rev-parse", "--verify", "--end-of-options", target], {
      cwd, timeout: GIT_REF_TIMEOUT_MS, shell: false, encoding: "utf8",
    }).catch(() => "");
    const sha = shaOut.trim();
    return {
      mergeCheck: "ancestor",
      mergeCommitSha: /^[0-9a-f]{7,40}$/i.test(sha) ? sha : null,
      checkedAt: new Date().toISOString(),
    };
  } catch {
    return undefined;
  }
}

/** Attach optional ref_name to supported tool payloads when not already provided. */
export async function injectRefIfSupported(
  toolName: string,
  args: Record<string, unknown>,
  resolver: () => Promise<string | undefined> = () => resolveActiveRef()
): Promise<Record<string, unknown>> {
  if (!REF_SCOPED_TOOLS.has(toolName)) { return args; }
  if (typeof args.ref_name === "string" && args.ref_name.trim().length > 0) {
    return args;
  }
  const activeRef = await resolver();
  if (!activeRef) { return args; }
  return { ...args, ref_name: activeRef };
}
