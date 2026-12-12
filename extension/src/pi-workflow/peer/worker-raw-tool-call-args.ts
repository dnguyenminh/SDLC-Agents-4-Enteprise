/**
 * SA4E-445 r25 (F2) — the ARGS of a RAW tool-call XML block.
 *
 * THE LIVE DEFECT (E2E run `preuat-qwen16k-r24`, worker `e698fab5`): the
 * 70% token-headroom brake aborted the exploration turn, the recovery ran the
 * FORMAT REPAIR turn, and the model — having NO evidence in its context —
 * re-emitted the SAME tool call as raw XML:
 *
 *     <tool_call>
 *     <function=read_code_block>
 *     <parameter=file_path>backend/src/modules/pega/expression/ExprOperators.ts</parameter>
 *     <parameter=start_line>60</parameter>
 *     <parameter=end_line>80</parameter>
 *     </function>
 *     </tool_call>
 *
 * The repair turn could not write a report because it never saw the source it
 * was asking for. This module extracts the file + the line range the worker
 * ASKED FOR, so the host can inline the REAL source into the repair prompt
 * (the "source of truth" of the repair).
 *
 * The detection/stripping of the raw XML itself lives in
 * `worker-raw-tool-call.ts` (reused here — never duplicated).
 */

/** The args a worker asked for in its raw tool-call XML. */
export interface RawToolCallArgs {
  /** The workspace-relative file the worker asked for. */
  filePath?: string;
  /** The 1-based start line the worker asked for. */
  startLine?: number;
  /** The 1-based end line the worker asked for. */
  endLine?: number;
}

/** A whole `<tool_call>…</tool_call>` block. */
const BLOCK_RE = /<tool_call>[\s\S]*?<\/tool_call>/gi;

/** The `<parameter=name>value</parameter>` of a raw tool call. */
const PARAM_RE = /<parameter\s*=\s*([\w.-]+)\s*>([\s\S]*?)<\/parameter>/gi;

/** The `<parameter name="x">value</parameter>` variant. */
const PARAM_ATTR_RE = /<parameter\s+name\s*=\s*["']([\w.-]+)["']\s*>([\s\S]*?)<\/parameter>/gi;

/** The `<tool_call>` blocks of the text (the whole text when there is none). */
function blocksOf(text: string): string[] {
  const blocks = text.match(BLOCK_RE);
  return blocks && blocks.length > 0 ? blocks : [text];
}

/** The parameter map of ONE block (the first spelling of a name wins). */
function paramsOf(block: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const source of [PARAM_ATTR_RE.source, PARAM_RE.source]) {
    const re = new RegExp(source, 'gi');
    let match = re.exec(block);
    while (match) {
      if (!map.has(match[1]!)) map.set(match[1]!, (match[2] ?? '').trim());
      match = re.exec(block);
    }
  }
  return map;
}

/** A positive integer line number (undefined when it is not one). */
function lineOf(raw: string | undefined): number | undefined {
  const value = Number.parseInt(raw ?? '', 10);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

/**
 * Parse the file path + the line range a worker asked for in its raw XML.
 *
 * @returns the args (empty when the text carries no usable parameter).
 */
export function parseRawToolCallArgs(text: string | undefined): RawToolCallArgs {
  const raw = text ?? '';
  if (!raw.trim()) return {};
  const out: RawToolCallArgs = {};
  for (const block of blocksOf(raw)) {
    const params = paramsOf(block);
    const file = params.get('file_path') ?? params.get('path');
    if (!out.filePath && file) out.filePath = file;
    if (out.startLine === undefined) out.startLine = lineOf(params.get('start_line'));
    if (out.endLine === undefined) out.endLine = lineOf(params.get('end_line'));
  }
  return out;
}
