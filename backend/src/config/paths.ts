/**
 * SA4E-445 — the WORKSPACE / PORT path resolvers of the backend config.
 *
 * BR-18 split: `config/index.ts` owns the CONFIG SNAPSHOT (loadConfig), this
 * module owns the PATH RESOLUTION (CLI args → env → cwd). Every helper is
 * re-exported from `config/index.ts`, so the public import path never changes.
 */
import * as path from 'path';
import * as fs from 'fs';
import { fileURLToPath } from 'url';

/** The CLI value of `--<flag>` (undefined when absent). */
function cliValue(flag: string): string | undefined {
  const args = process.argv.slice(2);
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

/** The workspace of the APP config (CLI → env → cwd). */
export function getWorkspacePath(): string {
  const cli = cliValue('--workspace');
  if (cli) return path.resolve(cli);
  const envWs = process.env.CODE_INTEL_WORKSPACE;
  if (envWs) return path.resolve(envWs);
  return process.cwd();
}

/**
 * SA4E-445 #3 / SA4E-475 — the REPO ROOT workspace.
 *
 * When the backend runs from its own `<repo>/backend` dir, this is the REPO
 * ROOT, not the backend package — otherwise `cwd:"backend"` and
 * `backend/src/...` paths resolve to `backend/backend/...` and fail with
 * SYMLINK_ESCAPE_FORBIDDEN. Detection is narrow: only when the parent
 * package.json declares `backend` as a workspace.
 *
 * ONE implementation, TWO public names (SA4E-475): the ENGINE workspace (the
 * code being indexed/reviewed/sandboxed) and the KB FILE-ACCESS boundary root
 * (what mem_ingest_file / stream_write_file may touch) MUST be the same root.
 * They used to differ (engine = repo root, KB = backend dir) which made every
 * repo-root document unreadable by the KB file tools.
 *
 * Kept SEPARATE from getWorkspacePath() (app config workspace) so app
 * bootstrap keeps loading its config/DB from the backend package.
 */
function resolveRepoWorkspaceRoot(): string {
  const cli = cliValue('--workspace');
  if (cli) return path.resolve(cli);
  const envWs = process.env.CODE_INTEL_WORKSPACE;
  if (envWs) return path.resolve(envWs);
  const cwd = process.cwd();
  if (path.basename(cwd) === 'backend') {
    const parent = path.dirname(cwd);
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(parent, 'package.json'), 'utf-8')) as { workspaces?: unknown };
      const workspaces = Array.isArray(pkg.workspaces) ? pkg.workspaces : [];
      const declaresBackend = workspaces.some((w) => String(w).replace(/^\.\//, '').replace(/\/$/, '') === 'backend');
      if (declaresBackend) return parent;
    } catch {
      /* not a monorepo root — keep cwd */
    }
  }
  return cwd;
}

/** SA4E-445 #3 — the ENGINE workspace (the code being indexed/reviewed/sandboxed). */
export function getEngineWorkspacePath(): string {
  return resolveRepoWorkspaceRoot();
}

/**
 * SA4E-475 — the KB/memory FILE-ACCESS boundary root.
 *
 * Path containment for every file-path tool (mem_ingest_file,
 * stream_write_file, embed_image, …) is pinned to THIS root — the repo root
 * when the backend runs from `<repo>/backend`. It is deliberately NOT
 * getWorkspacePath() (cwd → `<repo>/backend`), because the latter owns the DB
 * path (`.code-intel/index.db`) and must keep pointing at the backend package.
 */
export function getFileAccessBoundaryPath(): string {
  return resolveRepoWorkspaceRoot();
}

/** The viewer port (CLI → env → 3202). */
export function resolveViewerPort(): number {
  const cli = cliValue('--viewer-port');
  if (cli) return parseInt(cli, 10);
  const envPort = process.env['CODE_INTEL_VIEWER_PORT'];
  if (envPort) return parseInt(envPort, 10);
  return 3202;
}

/** The server port (CLI → env → 48721). */
export function resolvePort(): number {
  const cli = cliValue('--port');
  if (cli) return parseInt(cli, 10);
  const envPort = process.env['CODE_INTEL_PORT'];
  if (envPort) return parseInt(envPort, 10);
  return 48721;
}

/** A `file://` URI → a local path (raw path on failure). */
export function fileUriToPath(uri: string): string {
  try {
    return fileURLToPath(uri);
  } catch (err) {
    console.debug('[config] Non-file URI, falling back to raw path:', (err as Error).message);
    return uri.replace(/^file:\/\/\//, process.platform === 'win32' ? '' : '/');
  }
}

/** The orchestration config path from the CLI (`--config`), else null. */
export function resolveOrchestrationConfigPath(): string | null {
  const cli = cliValue('--config');
  return cli ? path.resolve(cli) : null;
}

/** The workspace from the CLI only (null when absent). */
export function resolveWorkspaceFromCli(): string | null {
  const cli = cliValue('--workspace');
  return cli ? path.resolve(cli) : null;
}

/** The workspace from env → root URI → cwd. */
export function resolveWorkspaceFromRoots(rootUri: string | null): string {
  const envWs = process.env['CODE_INTEL_WORKSPACE'];
  if (envWs) return path.resolve(envWs);
  if (rootUri) return path.resolve(fileUriToPath(rootUri));
  return process.cwd();
}
