/**
 * The VS Code modal that confirms ONE DANGEROUS_ARG_FORBIDDEN `sandbox_exec`
 * call: "Allow once" / "Deny". Closing the dialog counts as "Deny"
 * (fail-closed). `vscode` is imported lazily, so a headless host (tests, CLI)
 * that cannot load it refuses the call instead of crashing.
 */
import type { DangerousArgInfo } from './sandbox-dangerous-confirm.js';

/** The "allow" button label (the only answer that runs the command). */
export const ALLOW_ONCE = 'Allow once';
/** The "deny" button label. */
export const DENY = 'Deny';
/** Max chars of ONE argument in the preview (inline code can be huge). */
const MAX_ARG_PREVIEW = 160;
/** Max chars of the whole argument preview. */
const MAX_ARGS_PREVIEW = 700;

/** One argument made safe to display: control chars shown escaped, length capped. */
function previewArg(arg: string): string {
  const visible = arg.replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/[\x00-\x1f\x7f]/g, '?');
  return visible.length > MAX_ARG_PREVIEW ? `${visible.slice(0, MAX_ARG_PREVIEW)}…(${arg.length} chars)` : visible;
}

/**
 * The text of the dialog (exported for tests).
 * @param info the blocked call (executable, args, rule, detail, cwd)
 */
export function dangerousArgMessage(info: DangerousArgInfo): string {
  const args = info.args.map((a) => JSON.stringify(previewArg(a))).join(' ');
  const shown = args.length > MAX_ARGS_PREVIEW ? `${args.slice(0, MAX_ARGS_PREVIEW)} …` : args;
  return [
    `The agent wants to run a command blocked by ${info.rule} (arbitrary code execution).`,
    '',
    `Executable: ${info.executable}`,
    `Working dir: ${info.cwd}`,
    `Arguments: ${shown}`,
    `Rule hit: ${info.detail}`,
    '',
    'Allow it ONCE? Deny keeps it blocked for the rest of this session.',
  ].join('\n');
}

/**
 * Ask the user through a modal warning.
 * @returns true ONLY when the user chose "Allow once"
 */
export async function confirmDangerousArgWithVscode(info: DangerousArgInfo): Promise<boolean> {
  const vscode = await import('vscode');
  const choice = await vscode.window.showWarningMessage(dangerousArgMessage(info), { modal: true }, ALLOW_ONCE, DENY);
  return choice === ALLOW_ONCE;
}
