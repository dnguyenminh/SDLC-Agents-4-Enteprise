/**
 * SA4E-445 — the Activity & Sequence execution plan emitted in a worker tab.
 */
import { clipPlanText } from './delegation-plan-diagram-text.js';

/** Build the Activity & Sequence execution plan emitted in a worker tab before tool execution. */
export function buildWorkerActivitySequencePlan(role: string, scope: string, task: string): string {
  const firstLine = (task ?? '').split('\n').find((l) => l.trim().length > 0) ?? scope;
  const label = scope.startsWith(role) ? scope : `${role} → ${scope}`;
  return [
    `[PLAN FIRST — Activity & Sequence Diagram (${label})]`,
    `Task: ${clipPlanText(firstLine, 70)}`,
    'Activity Flow:',
    '  (1) KB & Symbol Lookup (mem_search + code_search) -> (2) Targeted Line-Range Read (read_code_block) & Thinking',
    '  -> (3) Compact Context: Raw Thinking & Evicted Outputs -> Temp KB | Key-Points Digest -> Active Context',
    '  -> (4) Cross-Validate Main Context Findings against Temp KB -> (5) Final Verified Report',
    'Sequence Flow:',
    '  Coordinator -> Worker: assign narrow scope',
    '  Worker -> CodeIntel/KB: (1) mem_search + code_search -> (2) read_code_block(file_path, start_line, end_line)',
    '  Worker -> Compactor: strip raw thinking & evict low-priority tool outputs',
    '  Compactor -> TempKB: store full thinking & evicted outputs (session-scoped)',
    '  Compactor -> Worker: retain compact Key-Points Digest in active context',
    '  Worker -> TempKB: cross-validate main context findings with Temp KB evidence',
    '  Worker -> Coordinator: deliver verified report',
  ].join('\n');
}
