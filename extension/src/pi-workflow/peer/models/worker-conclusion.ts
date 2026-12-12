/**
 * SA4E-445 PHẦN 9 (CC1..CC3) — the model + the parser of the worker's OWN
 * structured conclusions.
 *
 * THE ROOT CAUSE (UAT 2026-11-30, tab `4072cc67`):
 *   The compaction block took the worker's conclusions from
 *   `input.thinking?.trim().slice(0, 200)` — the FIRST 200 chars of the
 *   accumulated thinking buffer, i.e. the OPENING PREAMBLE
 *   ("Let me start by exploring my scope…"). The analysis itself (9.358 chars
 *   in that session) sat in the MIDDLE of the buffer and was thrown away.
 *   The result: 6/6 workers shipped a block whose `Decisions` was a preamble
 *   and whose `Important Context` was `(none yet)`.
 *
 * THE FIX (the worker writes its OWN conclusions — option (b)):
 *   The worker is asked to emit one structured line per conclusion. The HOST
 *   parses the lines, verifies each citation against the REAL source on disk,
 *   and assembles the block at ITEM boundaries (never cutting a line in half).
 *
 * WHY NOT A LLM SIDE-CALL (option (a)):
 *   The side-call would only see the ALREADY-EVICTED transcript, so it would
 *   summarise degraded material. The worker writes its conclusions while it
 *   still HAS them — that is the whole point of this change.
 *
 * THE LENGTH LIMIT (the user's objection to a `<= 300 chars` prompt):
 *   The model is NOT asked to compress. It writes one line per conclusion and
 *   the HOST decides what fits the budget — dropping whole items, never
 *   slicing a line in half (that is what produced the `- e` truncation).
 *
 * THE REPORT IS LOSSLESS:
 *   the conclusion lines STAY in the report — they carry a `file:line`
 *   citation, so the coordinator's report parser reads them as findings and
 *   nothing the worker wrote is ever dropped.
 */
import { z } from 'zod';

/** The two kinds of conclusion a worker may emit. */
export const WorkerConclusionKindSchema = z.enum(['FINDING', 'DECISION']);

/**
 * ONE worker conclusion — a structured line with a citation.
 *
 * `file_path` + `line` are the GROUNDING: a conclusion without a citation
 * cannot be verified, so it never enters the block.
 */
export const WorkerConclusionSchema = z.object({
  kind: WorkerConclusionKindSchema,
  /** Workspace-relative path of the cited file. */
  file_path: z.string().min(1),
  /** 1-based line of the citation. */
  line: z.number().int().min(1),
  /** The conclusion itself (the symptom, the cause or the decision). */
  text: z.string().min(4),
});

export type WorkerConclusionKind = z.infer<typeof WorkerConclusionKindSchema>;
export type WorkerConclusion = z.infer<typeof WorkerConclusionSchema>;

/** The prefix of a FINDING line. */
export const CONCLUSION_FINDING_PREFIX = 'FINDING:';
/** The prefix of a DECISION line. */
export const CONCLUSION_DECISION_PREFIX = 'DECISION:';

/**
 * The prompt fragment that asks the worker for structured conclusions.
 *
 * NO character limit is imposed on the model: the host owns the budget. The
 * model is only told to write ONE line per conclusion and to cite a real
 * `file:line` it actually read.
 *
 * SA4E-445 PHẦN 11 (EE5) — THE DIRECTIVE MUST MATCH THE PARSER:
 *   the old directive showed the examples as a markdown bullet WITH quotes
 *   (`- "FINDING: …"`), but the parser only accepted a line that STARTS with
 *   `FINDING:` — a model that followed the directive LITERALLY produced lines
 *   the parser dropped. The examples are now written exactly as the parser
 *   reads them, and the parser tolerates the decorations a model adds anyway
 *   (a bullet, `**bold**`, quotes).
 *
 * SA4E-445 P2 (the live r18 run) — THE TWO KINDS MUST NOT OVERLAP: a worker
 *   that labelled its REAL defects as `DECISION: …` made them invisible to the
 *   claim discipline. `FINDING` is therefore "a defect you assert" and
 *   `DECISION` is ONLY "you checked it and it is NOT a defect / by design".
 *   The PARSER is untouched (the prefix still decides the kind) — only the
 *   wording of the directive changed.
 */
export const WORKER_CONCLUSION_DIRECTIVE = [
  'Before the findings, output your CONCLUSIONS as one structured line each:',
  `${CONCLUSION_FINDING_PREFIX} <file>:<line> — <what is wrong there> (a DEFECT you assert)`,
  `${CONCLUSION_DECISION_PREFIX} <file>:<line> — <what you concluded> (checked and NOT a defect / by design)`,
  'Rules: FINDING = a defect you assert; DECISION = you checked it and it is NOT a defect;',
  'cite a file:line you ACTUALLY read; one conclusion per line; no prose paragraph;',
  'the host verifies every citation and drops the ones that do not hold.',
].join('\n');

/** A conclusion line WITHOUT a valid citation (the host drops it). */
export const UNGROUNDED_CONCLUSION_MARKER = '(ungrounded — no verifiable file:line citation)';

/**
 * The SHORT note that reaches the EXPLORATION prompt.
 *
 * SA4E-445 PHẦN 11 (EE5) — THE REACHABILITY DEFECT:
 *   the `WORKER_CONCLUSION_DIRECTIVE` was only in the headroom + synthesis
 *   prompts — the two prompts that run AFTER the brake. During the
 *   exploration the worker was never told to record a conclusion, so the
 *   PRIMARY source of the `Decisions` section (the worker's OWN grounded
 *   conclusions) could not exist at trip time — the block could only ever
 *   show the digest, i.e. the fallback.
 *
 *   This note is part of the worker TASK (every peer worker gets it), so it
 *   is on screen during the exploration — the worker records the conclusion
 *   while it still HAS the evidence, and the host harvests it from the
 *   reasoning buffer when the brake fires.
 *
 *   It is a NOTE (not a report request): the worker keeps working.
 *
 * SA4E-445 P2 — the wording is SHARPER (a DECISION is only "checked, NOT a
 *   defect") and SHORTER than the old one: the note lives in the leaf loadout,
 *   whose budget is PINNED at 8.400 chars (the 16K leaf worker).
 */
export const WORKER_CONCLUSION_NOTE =
  'Record each conclusion as ONE line "FINDING: <file>:<line> — <what is wrong>" ' +
  'or "DECISION: <file>:<line> — <checked, NOT a defect>"; ' +
  'the host keeps it when the citation holds. ';

/**
 * Strip the decorations a model adds around a conclusion line.
 *
 * SA4E-445 PHẦN 11 (EE5): the model writes `- FINDING: …`, `**FINDING:** …`
 * or `"FINDING: …"` — the parser must read the CONCLUSION, not the
 * decoration.
 *
 * SA4E-445 PHẦN 12 (FF1) — THE EMPHASIS AFTER THE COLON:
 *   the old code stripped the leading `*`s and then looked for the emphasis
 *   BEFORE the colon (`FINDING**:`) — but the shape a model writes most
 *   often is the emphasis AFTER it (`**FINDING:**`), so the stars stayed
 *   inside the path (`** src/a.ts`) and EVERY such conclusion was rejected
 *   as `file-missing`.
 */
function normalizeConclusionLine(raw: string): string {
  let line = (raw ?? '').trim();
  line = line.replace(/^(?:[-*•]|\d+[.)])\s+/, '');     // the list marker
  line = line.replace(/^["'](.*)["']$/, '$1');           // the surrounding quotes
  line = line.replace(/^\*+/, '');                      // the leading emphasis
  line = line.replace(/^([A-Za-z]+)\s*\*+\s*:/, '$1:');  // `**FINDING**:` → `FINDING:`
  line = line.replace(/^([A-Za-z]+):\s*\*+\s*/, '$1: ');  // `FINDING:**` → `FINDING: `
  return line.trim();
}

/**
 * Parse ONE conclusion line.
 *
 * The accepted shapes are `FINDING: path:line — text` and
 * `DECISION: path:line — text`. A line without a `file:line` citation parses
 * to `undefined` — the host never trusts an uncited conclusion.
 */
export function parseConclusionLine(raw: string): WorkerConclusion | undefined {
  const line = normalizeConclusionLine(raw);
  if (!line) return undefined;
  const kind = line.startsWith(CONCLUSION_FINDING_PREFIX)
    ? 'FINDING'
    : line.startsWith(CONCLUSION_DECISION_PREFIX)
      ? 'DECISION'
      : undefined;
  if (!kind) return undefined;
  const body = line.slice(line.indexOf(':') + 1).trim();
  const parsed = WorkerConclusionSchema.safeParse({ kind, ...splitCitation(body) });
  return parsed.success ? parsed.data : undefined;
}

/** Strip the backticks/quotes a model wrapped around a token. */
function stripDecoration(value: string): string {
  return (value ?? '').trim().replace(/^[`'"]+/, '').replace(/[`'"]+$/, '').trim();
}

/**
 * Split `path:line — text` into its citation and its text.
 *
 * SA4E-445 PHẦN 12 (FF1) — THE DECORATED CITATION:
 *   the model writes the path in backticks (`` `src/a.ts:3` ``) — the old
 *   code kept the backticks inside `file_path`, so the path did not exist
 *   on disk and the conclusion was rejected as `file-missing`.
 */
function splitCitation(body: string): { file_path: string; line: number; text: string } {
  const m = body.match(/^(.+?):(\d+)\s*[`'"]*\s*(?:[—–-]{1,2}\s*)?(.*)$/s);
  if (!m) return { file_path: '', line: 0, text: body };
  const text = (m[3] ?? '').trim().replace(/^[`'"]+\s*/, '').trim();
  return { file_path: stripDecoration(m[1]), line: Number(m[2]), text };
}

/** Parse EVERY conclusion line of a text (the order the worker wrote them is kept). */
export function parseConclusions(text: string): WorkerConclusion[] {
  const out: WorkerConclusion[] = [];
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const parsed = parseConclusionLine(raw);
    if (parsed) out.push(parsed);
  }
  return out;
}
