/**
 * SA4E-445 (S1-F3) — bounded per-turn tool-activity digest for batch checkpoints.
 *
 * The checkpoint used to persist a stub ("toolCalls=N, usedTokens=N"), so the
 * Final Synthesis prompt received ZERO real findings even when the turn had
 * read compiler errors or test failures. This digest records — with hard caps —
 * what the guard already observes: per-tool call/error counts, files touched,
 * and short snippets of failing results. It is the minimum evidence needed for
 * the synthesis prompt / markdown fallback to be useful.
 */
import { extractToolResultText } from '../pi-event-mapper.js';
import { getOrCreateEvidenceStore, type SessionEvidenceStore } from './session-evidence-store.js';
import { isToolFailureResult } from './repetitive-tool-call-detector.js';
import type { EvidenceCategory } from './session-evidence-types.js';
import type { TurnTripReason } from '../turn-trip.js';

export interface ToolDigestEntry {
  toolName: string;
  calls: number;
  errors: number;
}

export interface ToolFailureNote {
  toolName: string;
  snippet: string;
  filePath?: string;
}

export interface ToolDigestSnapshot {
  entries: ToolDigestEntry[];
  readPaths: string[];
  failures: ToolFailureNote[];
  /** SA4E-411 P1-2: tools that failed earlier but have since recovered. */
  recovered: string[];
}

const MAX_PATHS = 25;
const MAX_FAILURES = 3;
const MAX_SNIPPET = 200;
/** Tools whose argument identifies a file/scope worth remembering. */
const PATH_TOOLS = new Set(['read', 'read_code_block', 'grep', 'find', 'ls', 'code_search', 'edit', 'write']);
const PATH_KEYS = ['path', 'file_path', 'filePath', 'pattern', 'query'] as const;

/**
 * SA4E-445 item 5 — tools whose SUCCESSFUL output carries reusable findings.
 * Their raw result may be thousands of lines and later be replaced by an
 * `[evicted tool result]` tombstone during 16K compaction; harvesting a short
 * summary here keeps the finding alive in the evidence store.
 */
const HARVEST_TOOLS = new Set([
  'code_search', 'search_symbols', 'get_curated_context', 'get_file_skeleton',
  'read_code_block', 'get_repo_map', 'powershell', 'bash', 'sandbox_exec',
  // SA4E-445 v2.11: the 3-tier module context bundle (symbols + graph + KB
  // cards) is the highest-value reusable finding on a 16K tier — without
  // harvesting it, compaction replaces it with a tombstone and the synthesis
  // turn loses the map it just paid for.
  'get_module_context',
  // SA4E-445 P0 (§13): harvest from RAW read/grep/ls results too — workers on
  // 16K rely on them, and their output is exactly what scratchpad eviction
  // replaces with tombstones before the synthesis turn can use it.
  'read', 'grep', 'ls',
]);
/** Hard cap on the harvested snippet (chars) and on records per turn. */
const MAX_HARVEST_SNIPPET = 250;
const MAX_HARVEST_PER_TURN = 12;

/** First meaningful lines of a result, preferring error/failure/symbol lines. */
export function summarizeToolFinding(result: unknown): string {
  const text = extractToolResultText(result);
  if (!text) return '';
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const interesting = lines.filter((l) => /\bTS\d+\b|error|fail|✗|✖|symbol|function|class|interface/i.test(l));
  const picked = (interesting.length > 0 ? interesting : lines).slice(0, 6).join(' | ');
  return picked.slice(0, MAX_HARVEST_SNIPPET);
}

/**
 * Coarse category for a harvested finding (compiler / test / code symbol).
 * SA4E-445 item 5 fix: deliberately conservative — the bare word "error"
 * appears in ordinary source (grep results, log lines), so only a real
 * compiler/test signature counts. Everything else is a neutral code symbol.
 */
export function categorizeToolFinding(summary: string): EvidenceCategory {
  if (/\bTS\d+\b|error TS\d|\bError:.*\.ts\(/i.test(summary)) return 'compiler_error';
  if (/\bFATAL\b|\bFAIL(ED|URE)?\b|✗|✖|\b\d+ (failing|failed) tests?\b/i.test(summary)) return 'test_failure';
  return 'ast_symbol';
}

function extractPath(args: unknown): string | undefined {
  if (!args || typeof args !== 'object') return undefined;
  const record = args as Record<string, unknown>;
  for (const key of PATH_KEYS) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }
  return undefined;
}

function firstLine(text: string | undefined): string | undefined {
  if (!text) return undefined;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length > 0) return trimmed.slice(0, MAX_SNIPPET);
  }
  return undefined;
}

/** Accumulates a bounded digest from tool_execution_start/end events. */
export class ToolActivityDigest {
  private readonly counts = new Map<string, { calls: number; errors: number }>();
  private readonly pendingPaths = new Map<string, string>();
  private readonly readPaths = new Set<string>();
  private readonly failures: ToolFailureNote[] = [];
  private harvested = 0;

  /**
   * @param sessionId canonical evidence key (tab id) — when present, successful
   *   findings from key tools are harvested straight into the store (item 5).
   * @param resolvedProbe SA4E-411 P1-2 — when it returns true for a tool, that
   *   tool's earlier failures have HEALED and are dropped from the snapshot
   *   (replaced by a one-line "recovered" note) instead of being re-fed into
   *   the synthesis context as if they were still open problems.
   */
  constructor(
    private readonly sessionId?: string,
    private readonly workspaceRoot?: string,
    private readonly resolvedProbe?: (tool: string) => boolean
  ) {}

  observeStart(e: Record<string, unknown>): void {
    const toolName = String(e.toolName ?? '?');
    const id = String(e.toolCallId ?? '');
    const path = extractPath(e.args);
    if (!path) return;
    if (id) this.pendingPaths.set(id, path);
    if (PATH_TOOLS.has(toolName) && this.readPaths.size < MAX_PATHS) this.readPaths.add(path);
  }

  observeEnd(e: Record<string, unknown>): void {
    const toolName = String(e.toolName ?? '?');
    const id = String(e.toolCallId ?? '');
    const filePath = id ? this.pendingPaths.get(id) : undefined;
    if (id) this.pendingPaths.delete(id);
    const entry = this.counts.get(toolName) ?? { calls: 0, errors: 0 };
    entry.calls++;
    // SA4E-445 item 5 fix: a result that reads like a tool error is a FAILURE
    // even when the event has no isError flag (MCP bridge wraps errors as
    // content). Such results must NOT be harvested as findings.
    const failed = Boolean(e.isError) || isToolFailureResult(e.result);
    if (failed) {
      entry.errors++;
      this.noteFailure(toolName, e.result, filePath);
    } else {
      this.harvest(toolName, e.result, filePath);
    }
    this.counts.set(toolName, entry);
  }

  /** SA4E-445 item 5 — persist a <=250 char summary of a SUCCESSFUL finding. */
  private harvest(toolName: string, result: unknown, filePath?: string): void {
    if (!this.sessionId || !HARVEST_TOOLS.has(toolName) || this.harvested >= MAX_HARVEST_PER_TURN) return;
    const summary = summarizeToolFinding(result);
    if (!summary) return;
    this.harvested++;
    try {
      getOrCreateEvidenceStore(this.sessionId, this.workspaceRoot).addEvidence({
        category: categorizeToolFinding(summary),
        title: `Finding: ${toolName}`,
        description: summary,
        ...(filePath ? { filePath } : {}),
      });
    } catch { /* harvesting is best-effort — never break a turn */ }
  }

  private noteFailure(toolName: string, result: unknown, filePath?: string): void {
    if (this.failures.length >= MAX_FAILURES) return;
    const snippet = firstLine(extractToolResultText(result)) ?? 'tool call failed';
    this.failures.push({ toolName, snippet, ...(filePath ? { filePath } : {}) });
  }

  snapshot(): ToolDigestSnapshot {
    // SA4E-411 P1-2: a failure whose tool has since SUCCEEDED is noise — the
    // model already fixed it. Drop it from the failures the synthesis turn
    // sees, and surface it as a one-line recovery note instead.
    const recovered: string[] = [];
    const failures = this.failures.filter((f) => {
      if (this.resolvedProbe?.(f.toolName) === true) {
        if (!recovered.includes(f.toolName)) recovered.push(f.toolName);
        return false;
      }
      return true;
    });
    return {
      entries: [...this.counts.entries()].map(([toolName, c]) => ({ toolName, ...c })),
      readPaths: [...this.readPaths],
      failures,
      recovered,
    };
  }
}

/** One-line per-tool summary used inside the digest evidence record. */
export function formatDigestSummary(digest: ToolDigestSnapshot): string {
  const tools = digest.entries
    .map((e) => `${e.toolName}×${e.calls}${e.errors > 0 ? ` (${e.errors} failed)` : ''}`)
    .join(', ');
  const parts = [`Tools: ${tools || 'none'}`];
  if (digest.readPaths.length > 0) parts.push(`Files/scopes touched: ${digest.readPaths.join(', ')}`);
  // SA4E-411 P1-2: healed failures are compacted to a single line, so the
  // synthesis turn knows the history without re-reading the dead error text.
  if (digest.recovered.length > 0) parts.push(`Recovered (errors resolved): ${digest.recovered.join(', ')}`);
  return parts.join('\n');
}

/**
 * Persists the digest as evidence records (bounded: 1 digest + max 3 failures).
 * Reads the store the caller already resolved through the canonical key.
 */
export function captureDigestEvidence(
  store: SessionEvidenceStore,
  digest: ToolDigestSnapshot | undefined,
  tripReason?: TurnTripReason
): void {
  if (!digest || digest.entries.length === 0) return;
  const reasonLine = tripReason ? `\nTrip reason: ${tripReason}` : '';
  store.addEvidence({
    category: 'tool_activity',
    title: 'Batch Tool Activity Digest',
    description: `${formatDigestSummary(digest)}${reasonLine}`,
    ...(digest.readPaths.length > 0 ? { snippet: digest.readPaths.join('\n') } : {}),
  });
  for (const failure of digest.failures) {
    store.addEvidence({
      category: 'bug',
      title: `Tool failure: ${failure.toolName}`,
      description: failure.snippet,
      ...(failure.filePath ? { filePath: failure.filePath } : {}),
    });
  }
}
