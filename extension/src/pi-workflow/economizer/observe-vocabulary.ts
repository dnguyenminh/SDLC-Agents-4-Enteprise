/**
 * Command vocabulary and error classes (SA4E-445 B3).
 *
 * The vocabulary is the ONLY place that names an intent: the words that say
 * "this is a test run" or "this is a fetch" live here, and everything specific
 * to a project is a PARAMETER learned from the sessions. Keeping it apart
 * means the classification code stays a pure function of a command string.
 *
 * Port of the vocabulary / error tables in TokenEconomizer
 * `tokeneconomizer/microskills/observe.py`.
 */

/** What a command segment is FOR. */
export type CommandIntent =
  | 'run_tests'
  | 'run_interpreter'
  | 'build_check'
  | 'package_tool'
  | 'fetch'
  | 'vcs_probe'
  | 'other';

/** The environmental error classes a failing output can carry. */
export type ErrorClass =
  | 'module_missing'
  | 'command_missing'
  | 'script_missing'
  | 'usage_error'
  | 'permission_denied'
  | 'connection_refused'
  | 'name_resolution'
  | 'unreachable';

/** The error classes that mean "the WAY the command was called fails here". */
export const FORM_ERRORS: ReadonlySet<ErrorClass> = new Set([
  'module_missing', 'command_missing', 'script_missing', 'usage_error', 'permission_denied',
]);

/** The error classes that mean "this host cannot be reached". */
export const NETWORK_ERRORS: ReadonlySet<ErrorClass> = new Set([
  'connection_refused', 'name_resolution', 'unreachable',
]);

/** The vocabulary: the words that name an intent. */
export const VOCABULARY = {
  testRunners: ['pytest', 'vitest', 'jest', 'mocha', 'npm test', 'npm run test', 'yarn test', 'pnpm test', 'go test', 'cargo test', 'mvn test', 'tox', 'nox', 'unittest', 'runtests'],
  interpreters: ['python', 'python3', 'node', 'bun', 'deno', 'npx'],
  buildCheck: ['tsc', 'make', 'eslint', 'ruff', 'mypy', 'npm run build', 'pnpm build', 'cargo build', 'dotnet build'],
  packageTools: ['pip', 'pip3', 'npm', 'pnpm', 'yarn', 'cargo', 'poetry', 'uv'],
  fetches: ['curl', 'wget', 'git clone', 'git fetch', 'git pull', 'npm install', 'pnpm install', 'yarn install', 'pip install'],
} as const;

/** The VCS probe kinds the empty-probe fact can name. */
export type ProbeKind = 'remote' | 'branch' | 'tag' | 'fsck' | 'stash' | 'refs';

/** The error-class patterns, most specific first. */
export const ERROR_PATTERNS: ReadonlyArray<{ name: ErrorClass; re: RegExp }> = [
  { name: 'connection_refused', re: /ECONNREFUSED|Connection refused/i },
  { name: 'name_resolution', re: /Could not resolve host|Temporary failure in name resolution|Name or service not known|getaddrinfo|nodename nor servname|\bENOTFOUND\b/i },
  { name: 'unreachable', re: /Network is unreachable|No route to host|Connection timed out|Operation timed out|timed out after|ETIMEDOUT/i },
  { name: 'module_missing', re: /ModuleNotFoundError|Cannot find module|ERR_MODULE_NOT_FOUND|No module named/i },
  { name: 'command_missing', re: /is not recognized as an internal or external command|'[^']+' is not recognized|command not found|:\s*not found\b/i },
  { name: 'script_missing', re: /No such file or directory|ENOENT|can't open file|Cannot find module/i },
  { name: 'usage_error', re: /\busage:|Usage:|unknown option|unrecognized arguments|invalid option/i },
  { name: 'permission_denied', re: /Permission denied|EACCES|EPERM/i },
];
