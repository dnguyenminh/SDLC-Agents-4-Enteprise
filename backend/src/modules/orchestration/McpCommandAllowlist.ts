/**
 * McpCommandAllowlist — executable allowlist for stdio MCP servers.
 * SA4E-445 SEC-02 (HIGH-01).
 *
 * A stdio MCP server spawns a child process. Without an allowlist, any
 * writable MCP config turns into "run any executable the backend account can
 * run". The allowlist is therefore the control that keeps a stdio server to
 * package runners / language runtimes.
 *
 * Rules enforced here:
 * - the executable must be listed in SDLC_MCP_ALLOWED_COMMANDS
 *   (safe default: npx, uvx, node, python);
 * - absolute paths and any path separator are rejected;
 * - shell metacharacters are rejected in the command and in every argument;
 * - arguments may not hand control to another shell (sh, bash, cmd, -c, /c).
 */

/** A rejected command / argument. Mirrors McpConfigService's ValidationError. */
export interface CommandViolation {
  field: 'command' | 'args';
  message: string;
}

/**
 * Stable message used when an argument is not a string.
 * Shared with McpServerConfigValidator so both layers report the same text.
 */
export const ARGS_MUST_BE_STRINGS = 'Arguments must be strings';

/** Safe defaults — package runners and language runtimes only. */
export const DEFAULT_ALLOWED_COMMANDS: readonly string[] = ['npx', 'uvx', 'node', 'python'];

/** Env var holding the operator-managed allowlist (comma separated). */
export const ALLOWED_COMMANDS_ENV = 'SDLC_MCP_ALLOWED_COMMANDS';

/** Shell metacharacters that must never reach a spawned command line. */
const SHELL_METACHARACTERS = /[&|;$`><(){}]/;

/** Path separators — only a bare executable name is accepted. */
const PATH_SEPARATORS = /[/\\]/;

/** Absolute path shapes (POSIX root, Windows drive letter, UNC). */
const ABSOLUTE_PATH = /^(?:[/\\]|[A-Za-z]:[/\\]|\\\\)/;

/** Arguments that hand control to another shell. */
const SHELL_INVOCATION_TOKENS = new Set([
  'sh',
  'bash',
  'zsh',
  'cmd',
  'cmd.exe',
  'pwsh',
  'powershell',
  '-c',
  '/c',
  '/k',
  '-lc',
]);

/**
 * Interpreter inline-eval flags.
 *
 * `npx`, `node` and `python` are interpreters: `node -e "<code>"` or
 * `python -c "<code>"` would turn the allowlist into an arbitrary-code runner.
 * `-c` is already covered by SHELL_INVOCATION_TOKENS; the flags below close
 * the same hole for node's `-e` / `--eval` / `-p` / `--print`.
 *
 * CONSEQUENCE: `npx -p <pkg>` (npx --package) is rejected as well, because `-p`
 * is indistinguishable from node's `--print` at the argv level.
 *
 * NOTE: `npx` / `node` / `python` remain arbitrary-code-capable by operator
 * choice (e.g. `npx -y some-package` executes whatever that package does).
 * The allowlist narrows the surface, it is NOT a sandbox.
 */
const INTERPRETER_EVAL_FLAGS = new Set(['-e', '--eval', '-p', '--print']);

/** Resolve the effective allowlist; falls back to the safe default. */
export function parseAllowedCommands(raw?: string): string[] {
  const source = raw ?? process.env[ALLOWED_COMMANDS_ENV] ?? '';
  const fromEnv = source.split(',').map((value) => value.trim()).filter((value) => value.length > 0);
  return fromEnv.length > 0 ? fromEnv : [...DEFAULT_ALLOWED_COMMANDS];
}

/** True when the value contains a shell metacharacter. */
export function isShellMeta(value: string): boolean {
  return SHELL_METACHARACTERS.test(value);
}

/** True when the argument tries to invoke another shell. */
export function isShellInvocation(arg: string): boolean {
  return SHELL_INVOCATION_TOKENS.has(arg.toLowerCase());
}

/** True when the argument is an interpreter inline-eval flag. */
export function isInterpreterEvalFlag(arg: string): boolean {
  return INTERPRETER_EVAL_FLAGS.has(arg.toLowerCase());
}

/** True when the value looks like a path instead of a bare executable name. */
export function isPathLike(value: string): boolean {
  return PATH_SEPARATORS.test(value) || ABSOLUTE_PATH.test(value);
}

function validateCommandName(command: string, allowed: Set<string>): CommandViolation[] {
  if (isPathLike(command)) {
    return [{ field: 'command', message: 'Command must be a bare executable name without path separators' }];
  }
  if (isShellMeta(command)) {
    return [{ field: 'command', message: 'Command must not contain shell metacharacters' }];
  }
  if (!allowed.has(command)) {
    return [{ field: 'command', message: 'Command is not in the allowed list' }];
  }
  return [];
}

function validateArgs(args: string[]): CommandViolation[] {
  const violations: CommandViolation[] = [];
  for (const arg of args) {
    if (typeof arg !== 'string') {
      violations.push({ field: 'args', message: ARGS_MUST_BE_STRINGS });
    } else if (isShellMeta(arg)) {
      violations.push({ field: 'args', message: 'Arguments must not contain shell metacharacters' });
    } else if (isShellInvocation(arg)) {
      violations.push({ field: 'args', message: 'Arguments must not invoke another shell' });
    } else if (isInterpreterEvalFlag(arg)) {
      violations.push({ field: 'args', message: 'Arguments must not use an interpreter inline-eval flag' });
    }
  }
  return violations;
}

/**
 * Validate a stdio command + args against the allowlist.
 * @param command executable name taken from the MCP server config
 * @param args arguments passed to the executable
 * @returns one violation per rejected rule (empty when the config is valid)
 */
export function validateMcpCommand(command: string, args: string[] = []): CommandViolation[] {
  const allowed = new Set(parseAllowedCommands());
  return [...validateCommandName(command, allowed), ...validateArgs(args)];
}
