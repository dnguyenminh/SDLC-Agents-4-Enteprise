/**
 * Models for the ide_current_chat* tools — zod schemas for tool arguments
 * and for the (heterogeneous) persisted chat tab/message shapes, plus the
 * normalized DTOs the tools return.
 */
import { z } from "zod";

// ─── Tool arguments ─────────────────────────────────────────────────────────

/** Args for ide_current_chatListTabs. */
export const ListTabsArgsSchema = z.object({
  nameContains: z.string().optional(),
  parentTabId: z.string().optional(),
  includeArchived: z.boolean().default(true),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

/** Args for ide_current_chatGetTab. maxChars caps each message's text. */
export const GetTabArgsSchema = z.object({
  tabId: z.string().min(1),
  role: z.string().optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  maxChars: z.coerce.number().int().min(100).max(20000).default(2000),
});

/** Args for ide_current_chatSearch. contextChars = snippet width around a hit. */
export const SearchArgsSchema = z.object({
  query: z.string().min(1),
  tabId: z.string().optional(),
  role: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  contextChars: z.coerce.number().int().min(50).max(2000).default(300),
});

export type ListTabsArgs = z.infer<typeof ListTabsArgsSchema>;
export type GetTabArgs = z.infer<typeof GetTabArgsSchema>;
export type SearchArgs = z.infer<typeof SearchArgsSchema>;

// ─── Persisted shapes (lenient: webview writes many message variants) ───────

/** Tool call record carried by role="tool" messages. */
export const RawToolDataSchema = z.object({
  name: z.string().optional(),
  status: z.string().optional(),
  args: z.unknown().optional(),
  result: z.unknown().optional(),
  duration: z.number().optional(),
}).passthrough();

/** One persisted message: text lives in content | text | toolData | label. */
export const RawMessageSchema = z.object({
  role: z.string(),
  content: z.string().nullish(),
  text: z.string().nullish(),
  label: z.string().optional(),
  timestamp: z.union([z.string(), z.number()]).optional(),
  durationMs: z.number().optional(),
  agentTabId: z.string().optional(),
  toolData: RawToolDataSchema.optional(),
}).passthrough();

/** One persisted tab. */
export const RawTabSchema = z.object({
  id: z.string(),
  name: z.string().default(""),
  messages: z.array(z.unknown()).default([]),
  tokenCount: z.number().optional(),
  maxTokens: z.number().optional(),
  model: z.string().optional(),
  engineRunId: z.string().optional(),
  parentTabId: z.string().optional(),
  archived: z.boolean().optional(),
}).passthrough();

export type RawMessage = z.infer<typeof RawMessageSchema>;
export type RawTab = z.infer<typeof RawTabSchema>;

// ─── Normalized DTOs returned by the tools ──────────────────────────────────

/** Tool-call metadata of a normalized message. */
export interface NormalizedToolInfo {
  name?: string;
  status?: string;
  durationMs?: number;
}

/** A message flattened to plain text, keeping its original index. */
export interface NormalizedMessage {
  index: number;
  role: string;
  text: string;
  /** Full text length before truncation. */
  length: number;
  truncated: boolean;
  timestamp?: string;
  durationMs?: number;
  tool?: NormalizedToolInfo;
  /** Child/parent tab referenced by an agent-link message. */
  linkTabId?: string;
  /** True when the stored message failed schema validation. */
  invalid?: boolean;
}

/** Tab metadata without message bodies. */
export interface TabSummary {
  id: string;
  name: string;
  active: boolean;
  archived: boolean;
  messageCount: number;
  roleCounts: Record<string, number>;
  tokenCount?: number;
  maxTokens?: number;
  model?: string;
  engineRunId?: string;
  parentTabId?: string;
  firstTimestamp?: string;
  lastTimestamp?: string;
}

/** One search hit. */
export interface SearchHit {
  tabId: string;
  tabName: string;
  index: number;
  role: string;
  snippet: string;
}
