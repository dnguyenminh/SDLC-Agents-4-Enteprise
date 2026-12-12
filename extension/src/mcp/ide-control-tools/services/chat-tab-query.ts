/**
 * chat-tab-query — pure query functions over a persisted SDLC Chat state:
 * list tab summaries, page through one tab's messages, and full-text search.
 * No I/O: callers pass the loaded ChatStateSnapshot.
 */
import type { ChatStateSnapshot } from "../../../chat-panel/models/chat-state-snapshot";
import type {
  GetTabArgs,
  ListTabsArgs,
  NormalizedMessage,
  RawTab,
  SearchArgs,
  SearchHit,
  TabSummary,
} from "../models/chat-tool-models";
import { messageText, normalizeMessage, parseTab, roleOf } from "./chat-message-normalizer";
import { RawMessageSchema } from "../models/chat-tool-models";

/** All valid tabs of a snapshot (malformed tab entries are dropped). */
function tabsOf(snapshot: ChatStateSnapshot): RawTab[] {
  const raw = snapshot.state?.tabs ?? [];
  return raw.map(parseTab).filter((t): t is RawTab => t !== undefined);
}

/** Count messages per role. */
function countRoles(messages: unknown[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const m of messages) counts[roleOf(m)] = (counts[roleOf(m)] ?? 0) + 1;
  return counts;
}

/** Timestamps of the first and last timestamped message. */
function timeRange(messages: unknown[]): { first?: string; last?: string } {
  const stamps = messages
    .map((m, i) => normalizeMessage(m, i, 0).timestamp)
    .filter((t): t is string => t !== undefined);
  return { first: stamps[0], last: stamps[stamps.length - 1] };
}

/** Build the summary DTO of one tab. */
function summarize(tab: RawTab, activeTabId: string | undefined): TabSummary {
  const { first, last } = timeRange(tab.messages);
  return {
    id: tab.id, name: tab.name, active: tab.id === activeTabId,
    archived: tab.archived === true, messageCount: tab.messages.length,
    roleCounts: countRoles(tab.messages), tokenCount: tab.tokenCount,
    maxTokens: tab.maxTokens, model: tab.model, engineRunId: tab.engineRunId,
    parentTabId: tab.parentTabId, firstTimestamp: first, lastTimestamp: last,
  };
}

/** Whether a tab passes the list filters. */
function matchesListFilter(tab: RawTab, args: ListTabsArgs): boolean {
  if (!args.includeArchived && tab.archived) return false;
  if (args.parentTabId && tab.parentTabId !== args.parentTabId) return false;
  if (!args.nameContains) return true;
  return tab.name.toLowerCase().includes(args.nameContains.toLowerCase());
}

/**
 * List tab summaries (no message bodies), in stored order.
 * @param snapshot - Loaded chat state
 * @param args - Validated list args
 */
export function listTabs(snapshot: ChatStateSnapshot, args: ListTabsArgs) {
  const activeTabId = snapshot.state?.activeTabId;
  const matched = tabsOf(snapshot).filter((t) => matchesListFilter(t, args));
  const tabs = matched.slice(args.offset, args.offset + args.limit).map((t) => summarize(t, activeTabId));
  return { savedAt: snapshot.savedAt, activeTabId, total: matched.length, offset: args.offset, tabs };
}

/** Find a tab by id or throw a clear error. */
function requireTab(snapshot: ChatStateSnapshot, tabId: string): RawTab {
  const tab = tabsOf(snapshot).find((t) => t.id === tabId);
  if (!tab) throw new Error(`Chat tab '${tabId}' not found — call ide_current_chatListTabs for valid ids.`);
  return tab;
}

/**
 * One page of a tab's messages, optionally filtered by role. Indices refer
 * to positions in the full tab so pages can be cross-referenced.
 * @param snapshot - Loaded chat state
 * @param args - Validated get-tab args
 * @throws Error if the tab id does not exist
 */
export function getTabPage(snapshot: ChatStateSnapshot, args: GetTabArgs) {
  const tab = requireTab(snapshot, args.tabId);
  const indexed = tab.messages.map((m, i) => ({ m, i })).filter(({ m }) => !args.role || roleOf(m) === args.role);
  const page: NormalizedMessage[] = indexed
    .slice(args.offset, args.offset + args.limit)
    .map(({ m, i }) => normalizeMessage(m, i, args.maxChars));
  const nextOffset = args.offset + page.length < indexed.length ? args.offset + page.length : null;
  return { savedAt: snapshot.savedAt, tab: summarize(tab, snapshot.state?.activeTabId), total: indexed.length, offset: args.offset, nextOffset, messages: page };
}

/** Snippet of `text` centred on the hit at `pos`. */
function snippetAt(text: string, pos: number, queryLen: number, width: number): string {
  const start = Math.max(0, pos - Math.floor(width / 2));
  const end = Math.min(text.length, pos + queryLen + Math.floor(width / 2));
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

/** Search hit for one message, or undefined when it does not match. */
function hitFor(tab: RawTab, raw: unknown, index: number, args: SearchArgs): SearchHit | undefined {
  const parsed = RawMessageSchema.safeParse(raw);
  if (!parsed.success || (args.role && parsed.data.role !== args.role)) return undefined;
  const text = messageText(parsed.data);
  const pos = text.toLowerCase().indexOf(args.query.toLowerCase());
  if (pos < 0) return undefined;
  const snippet = snippetAt(text, pos, args.query.length, args.contextChars);
  return { tabId: tab.id, tabName: tab.name, index, role: parsed.data.role, snippet };
}

/**
 * Case-insensitive substring search across tabs (or one tab).
 * @param snapshot - Loaded chat state
 * @param args - Validated search args
 * @returns Hits (capped at limit) and whether more hits were cut off
 */
export function searchMessages(snapshot: ChatStateSnapshot, args: SearchArgs) {
  const tabs = args.tabId ? [requireTab(snapshot, args.tabId)] : tabsOf(snapshot);
  const hits: SearchHit[] = [];
  let truncated = false;
  for (const tab of tabs) {
    for (let i = 0; i < tab.messages.length; i++) {
      const hit = hitFor(tab, tab.messages[i], i, args);
      if (!hit) continue;
      if (hits.length >= args.limit) { truncated = true; break; }
      hits.push(hit);
    }
    if (truncated) break;
  }
  return { savedAt: snapshot.savedAt, query: args.query, truncated, hits };
}
