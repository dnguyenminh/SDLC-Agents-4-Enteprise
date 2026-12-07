/**
 * SA4E-445 PHẦN 9 (CC3/CC5) — the RAW TOOL-CALL XML detector.
 *
 * THE LIVE DEFECT (UAT 2026-11-30, tab `4072cc67`):
 *   the worker shipped its reply as raw XML:
 *
 *      <tool_call>
 *       <function=read_code_block>…</function>
 *       </tool_call>
 *
 *   The XML has no `file:line` citation, so `hasStructuredFinding()` was
 *   false and the scope was flagged `GAP` (KB #651579) — the worker was
 *   punished for following the preamble that demanded a tool call.
 *
 * THE ROOT CAUSE (not the symptom):
 *   the BB2 synthesis lock EMPTIED the tool schema set completely, so the
 *   model had no valid schema to call and emitted the call AS TEXT. The
 *   lock now keeps `submit_finding` (a schema the model may legitimately
 *   call), and this module is the SAFETY NET for the models that still do
 *   it: a reply made of raw tool-call XML is NOT a report.
 *
 * THE TWO ACTIONS:
 *   1. the XML is stripped from the reply (it is never worker content);
 *   2. a reply that WAS raw tool-call XML is treated as "no report" — the
 *      work loop then runs the synthesis path (the verified findings report
 *      or the thinking fallback), instead of shipping the XML to the
 *      coordinator.
 */

/** The markers of a raw tool call emitted as text. */
const RAW_TOOL_CALL_RE = /<tool_call>|<\/tool_call>|<function\s*=|<parameter\s*=|<tool\s+name=/i;

/** A whole `<tool_call>…</tool_call>` block. */
const TOOL_CALL_BLOCK_RE = /<tool_call>[\s\S]*?<\/tool_call>/gi;

/** A stray `<function=…>` / `<parameter=…>` fragment. */
const TOOL_CALL_FRAGMENT_RE = /<\/?(?:function|parameter|tool\s+name)[^>]*>[^\n]*/gi;

/** True when the text carries a raw tool call (the model had no schema). */
export function hasRawToolCallXml(text: string | undefined): boolean {
  const t = (text ?? '').trim();
  if (!t) return false;
  return RAW_TOOL_CALL_RE.test(t);
}

/** Remove every raw tool-call block/fragment from the text. */
export function stripRawToolCallXml(text: string | undefined): string {
  const t = text ?? '';
  if (!t.trim()) return '';
  return t
    .replace(TOOL_CALL_BLOCK_RE, '')
    .replace(TOOL_CALL_FRAGMENT_RE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
