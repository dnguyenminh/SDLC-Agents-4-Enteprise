/**
 * Per-turn advisory guard for repeated syntax errors inside `sandbox_exec`.
 *
 * When a model runs inline `python -c` / `node -e` and hits SyntaxError (or
 * equivalent) >= 2 times in one turn, append a short factual note so it
 * simplifies the expression or checks quoting/escaping before retrying.
 * Never blocks, never aborts, never prescribes a hardcoded tool menu.
 */
import { eventText } from './tool-feedback-enoent.js';
import type { FeedbackResultEvent, FeedbackResultPatch } from './models/tool-feedback.js';

const SYNTAX_ERROR_RE = /\b(SyntaxError|IndentationError|Unexpected token|Unterminated string|Invalid or unexpected token|ParserError|StringMissingTerminator|MissingEndParenthesis|Missing terminator)\b|The string is missing the terminator/i;
const ADVISORY_THRESHOLD = 2;

function executableKey(e: FeedbackResultEvent): string {
  const raw = typeof e.input?.executable === 'string' ? e.input.executable : 'sandbox_exec';
  return raw.trim().toLowerCase().replace(/\.(exe|cmd|bat)$/, '') || 'sandbox_exec';
}

export class SandboxSyntaxGuard {
  private readonly counts = new Map<string, number>();

  reset(): void {
    this.counts.clear();
  }

  handle(e: FeedbackResultEvent, prior?: FeedbackResultPatch): FeedbackResultPatch | undefined {
    if (e.toolName !== 'sandbox_exec') return prior;
    const text = prior ? prior.content.map((c) => c.text).join('\n') : eventText(e);
    if (!text || !SYNTAX_ERROR_RE.test(text)) return prior;
    const exe = executableKey(e);
    const count = (this.counts.get(exe) ?? 0) + 1;
    this.counts.set(exe, count);
    if (count < ADVISORY_THRESHOLD) return prior;
    const note = `\n\n[SANDBOX_NOTE] ${exe} hit a syntax error ${count} times this turn. Double-check quoting/escaping or simplify the inline code before retrying.`;
    return {
      ...(prior ?? {}),
      content: [{ type: 'text', text: text + note }],
    };
  }
}
