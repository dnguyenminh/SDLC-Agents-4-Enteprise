/**
 * SA4E-454 dot 8.5 Muc 2 — the REAL DEEP COMPACTION of the Pi SDK — Core logic.
 */
import { proportionalCompactionMaxOutputTokens, usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import { deriveBudgetSnapshot, resolveBudgetPolicy } from '../../pi-agent/parametric-budget.js';
import { foldThinking } from '../peer/worker-compaction-rolling-fold.js';
import type { CompactionSections } from '../peer/models/compaction-sections.js';

import {
  DEEP_COMPACTION_TIMEOUT_MS,
  type DeepCompactionOptions,
  type Preparation,
  type CompactionLlm,
} from './deep-compaction-types.js';
import {
  conversationText,
  buildRoleBoundariesSection,
  extractOriginalUserGoal,
  deepPrompt,
  postCheckSummary,
} from './deep-compaction-helpers.js';

/** One bounded digest call (timeout + parametric summaryChars cap + anti-rumination). */
async function deepSummary(text: string, prep: { fileOps?: { read?: Set<string>; edited?: Set<string> } }, llm: CompactionLlm, nCtx: number,
  dynamicBudget: number, signal: AbortSignal, originalUserGoal: string, roleBoundaries: string): Promise<string | undefined> {
  const policy = resolveBudgetPolicy();
  const snap = deriveBudgetSnapshot({ nCtx });
  const maxTokens = proportionalCompactionMaxOutputTokens(usableFromNCtx(nCtx), dynamicBudget);
  const parametricSummaryCap = Math.floor(snap.cEff * policy.summaryBudgetRatio * snap.usable);
  const maxSummaryChars = Math.max(0, Math.min(parametricSummaryCap, Math.floor(maxTokens * snap.cEff)));
  const raw = await llm.chat(
    [
      { role: 'system', content: 'You compress coding-agent conversations. Output ONLY the 9 markdown sections.' },
      { role: 'user', content: deepPrompt(text, originalUserGoal, roleBoundaries) },
    ],
    { maxTokens, signal, disableThinking: true },
  );
  const summary = postCheckSummary(raw ?? '', prep, maxSummaryChars);
  return summary.trim().length >= 80 ? summary : undefined;
}

/** The fold+summarise pipeline (fail-open: `undefined` ⇒ the SDK default runs). */
export async function deepCompactionResult(
  prep: { fileOps?: { read?: Set<string>; edited?: Set<string> }; messagesToSummarize?: { role?: string; content?: unknown }[]; turnPrefixMessages?: { role?: string; content?: unknown }[]; previousSummary?: string },
  opts: { nCtx?: number; llm?: { chat: (messages: { role: string; content: string }[], options?: { maxTokens?: number; signal?: AbortSignal; disableThinking?: boolean }) => Promise<string> }; estimatedStaticTokens?: number; originalUserGoal?: string; role?: string; workspaceRoot?: string },
  signal: AbortSignal
): Promise<{ summary: string; tokensBefore?: number; firstKeptEntryId?: string } | undefined> {
  const nCtx = opts.nCtx ?? 0;
  if (!opts.llm || !(nCtx > 0)) return undefined;

  let text = conversationText(prep);
  const budget80 = Math.floor(usableFromNCtx(nCtx) * 0.80 * 3.5);
  if (text.length > budget80) {
    const folded = await foldThinking({ llm: opts.llm as never, thinking: text, nCtx });
    if (folded.failed) return undefined;
    text = folded.text;
  }

  try {
    // dot 8.6 Muc 2: the digest budget derives from the DYNAMIC window (usable − static).
    const usable = usableFromNCtx(nCtx);
    const staticTokens = Math.max(0, opts.estimatedStaticTokens ?? 0);
    const dynamicBudget = staticTokens > 0 ? Math.max(4_000, usable - staticTokens) : usable;

    // SA4E-445 FIX #8: extract original user goal and role boundaries
    const originalUserGoal = opts.originalUserGoal ?? extractOriginalUserGoal(text);
    const roleBoundaries = buildRoleBoundariesSection(opts.role, opts.workspaceRoot);

    return await withTimeout(deepSummary(text, prep, opts.llm, nCtx, dynamicBudget, signal, originalUserGoal, roleBoundaries), signal);
  } catch {
    return undefined;
  }
}

/** The wrapped digest result (the `{ summary }` envelope of the pipeline). */
interface DeepSummary { summary: string }

/** Reject when the overall signal aborted (the SDK aborted the compaction). */
export function withTimeout(p: Promise<string | undefined>, signal: AbortSignal): Promise<{ summary: string } | undefined> {
  return Promise.race([
    p.then((s) => (s ? { summary: s } : undefined)),
    new Promise<undefined>((resolve) => {
      const t = setTimeout(() => resolve(undefined), 60_000);
      signal.addEventListener('abort', () => { clearTimeout(t); resolve(undefined); }, { once: true });
    }),
  ]);
}