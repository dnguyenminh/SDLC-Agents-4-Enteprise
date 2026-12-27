/**
 * SA4E-454 M2 (bit H3) — the COMMAND-EXEC entries of the evidence ledger.
 *
 * The H3 hole: the ledger recorded only READ tools, so a model could claim
 * "đã chạy vitest PASS" while NO command ever ran. This module records every
 * TERMINAL tool call (bash / powershell / sandbox_exec / run_command /
 * execute_command) as a `command-exec` entry with the REAL command string and
 * the REAL exit code when the host can see one.
 *
 * HONESTY RULE (spec §2): when a path carries no exit code, `exitCode` stays
 * UNDEFINED — it is never fabricated (0 would fake a success).
 */
import { sha1 } from './evidence-ledger-hash.js';
import type { LedgerEntry, LedgerFile } from './models/evidence-ledger.js';

/** The canonical terminal tools of the ledger schema. */
export type CommandExecTool = 'bash' | 'run_command' | 'execute_command';

/** Shell-like tools map to the canonical `bash` entry. */
const TERMINAL_ALIASES: Record<string, CommandExecTool> = {
  bash: 'bash', powershell: 'bash', shell: 'bash', exec: 'bash', sandbox_exec: 'bash',
  run_command: 'run_command', shell_command: 'run_command',
  execute_command: 'execute_command', execute: 'execute_command',
};

/** True when the tool name is a terminal/shell tool (an alias or a canonical one). */
export function isTerminalToolName(toolName: string): boolean {
  return toolName in TERMINAL_ALIASES;
}

/** The canonical ledger tool of a terminal alias (unknown names are not terminal). */
export function canonicalCommandTool(toolName: string): CommandExecTool | undefined {
  return TERMINAL_ALIASES[toolName];
}

/** The command string the model REALLY ran (from the tool args, never invented). */
export function buildCommandString(args: Record<string, unknown> | undefined): string {
  const a = args ?? {};
  if (typeof a.command === 'string' && a.command.trim()) return a.command.trim().slice(0, 500);
  if (typeof a.executable === 'string' && a.executable.trim()) {
    const rest = Array.isArray(a.args) ? a.args.filter((x): x is string => typeof x === 'string') : [];
    return `${a.executable.trim()} ${rest.join(' ')}`.trim().slice(0, 500);
  }
  return JSON.stringify(a).slice(0, 500);
}

/** The exit code the result text carries (`exitCode=<N>` — the sandbox contract). */
function exitCodeFromText(resultText: string): number | undefined {
  const m = /(?:^|\n)\s*exitCode=(-?\d+)\b/.exec(resultText);
  return m ? Number(m[1]) : undefined;
}

/**
 * The REAL exit code of a finished terminal call: `details.exitCode` (the
 * sandbox tool contract) first, then the `exitCode=<N>` prefix of the result
 * text. NOTHING visible ⇒ undefined (never fabricated).
 */
export function parseExitCode(result: unknown): number | undefined {
  const details = (result as { details?: { exitCode?: unknown } } | null | undefined)?.details;
  const fromDetails = typeof details?.exitCode === 'number' ? details.exitCode : undefined;
  if (fromDetails !== undefined) return fromDetails;
  const text = typeof result === 'string' ? result
    : ((result as { content?: Array<{ text?: unknown }> } | null | undefined)?.content ?? [])
      .map((c) => (typeof c?.text === 'string' ? c.text : '')).join('\n');
  return exitCodeFromText(text);
}

/** A deterministic-but-unique id for ONE execution (re-runs are NOT deduped). */
function execEntryId(file: LedgerFile, tool: CommandExecTool, command: string): string {
  const runNo = file.entries.filter((e) => e.kind === 'command-exec').length;
  return sha1(`${tool}|${command}|#${runNo}`);
}

/**
 * Record ONE finished terminal call as a `command-exec` ledger entry.
 * Re-runs of the same command are DISTINCT entries (the second run may have
 * fixed the first). Never throws.
 */
export function recordCommandExec(
  file: LedgerFile,
  toolName: string,
  args: Record<string, unknown> | undefined,
  result: unknown,
  isError: boolean,
): LedgerEntry | null {
  const tool = canonicalCommandTool(toolName);
  if (!tool) return null;
  const command = buildCommandString(args);
  const exitCode = parseExitCode(result);
  const entry: LedgerEntry = {
    id: execEntryId(file, tool, command),
    tool,
    kind: 'command-exec',
    args: { command },
    symbols: [],
    found: !isError,
    at: new Date().toISOString(),
    ...(command ? { command } : {}),
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(isError ? { isError: true } : {}),
  };
  file.entries.push(entry);
  file.updatedAt = new Date().toISOString();
  return entry;
}
