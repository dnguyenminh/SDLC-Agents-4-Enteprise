/**
 * chat-message-normalizer — flattens the heterogeneous persisted chat
 * messages (assistant/user content, thinking text, tool calls, agent links,
 * peer tasks) into a single plain-text NormalizedMessage shape.
 */
import {
  RawMessageSchema,
  RawTabSchema,
  type NormalizedMessage,
  type RawMessage,
  type RawTab,
} from "../models/chat-tool-models";

/** Max chars of tool args rendered inline — args are context, not payload. */
const TOOL_ARGS_PREVIEW = 300;

/**
 * Parse a persisted tab, skipping entries that are not tabs.
 * @param raw - Unvalidated tab object from chat-state.json
 * @returns Parsed tab or undefined when the entry is malformed
 */
export function parseTab(raw: unknown): RawTab | undefined {
  const parsed = RawTabSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

/** Render an unknown value (tool args/result) as compact text. */
function stringify(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Text of a role="tool" message: `name(args) [status] → result`. */
function toolText(msg: RawMessage): string {
  const td = msg.toolData!;
  const args = stringify(td.args).slice(0, TOOL_ARGS_PREVIEW);
  const head = `${td.name ?? "tool"}(${args}) [${td.status ?? "unknown"}]`;
  const result = stringify(td.result);
  return result ? `${head} → ${result}` : head;
}

/**
 * Full (untruncated) plain text of a validated message.
 * @param msg - Validated message
 * @returns Best available text: content, text, tool call, or link label
 */
export function messageText(msg: RawMessage): string {
  if (msg.content) return msg.content;
  if (msg.text) return msg.text;
  if (msg.toolData) return toolText(msg);
  return msg.label ?? "";
}

/** Normalize a timestamp (ISO string or epoch ms) to ISO. */
function toIso(ts: string | number | undefined): string | undefined {
  if (ts === undefined) return undefined;
  const date = new Date(ts);
  return Number.isNaN(date.getTime()) ? String(ts) : date.toISOString();
}

/** Build the DTO for a message that passed validation. */
function fromValid(msg: RawMessage, index: number, maxChars: number): NormalizedMessage {
  const full = messageText(msg);
  const out: NormalizedMessage = {
    index, role: msg.role, text: full.slice(0, maxChars),
    length: full.length, truncated: full.length > maxChars,
  };
  const ts = toIso(msg.timestamp ?? (msg.toolData?.timestamp as string | number | undefined));
  if (ts) out.timestamp = ts;
  if (msg.durationMs !== undefined) out.durationMs = msg.durationMs;
  if (msg.toolData) out.tool = { name: msg.toolData.name, status: msg.toolData.status, durationMs: msg.toolData.duration };
  if (msg.agentTabId) out.linkTabId = msg.agentTabId;
  return out;
}

/**
 * Normalize one persisted message. Malformed entries are flagged, not thrown,
 * so one bad record never hides the rest of a tab.
 * @param raw - Unvalidated message
 * @param index - Position of the message in its tab
 * @param maxChars - Max chars of text to keep
 */
export function normalizeMessage(raw: unknown, index: number, maxChars: number): NormalizedMessage {
  const parsed = RawMessageSchema.safeParse(raw);
  if (parsed.success) return fromValid(parsed.data, index, maxChars);
  const text = stringify(raw).slice(0, maxChars);
  return { index, role: "unknown", text, length: text.length, truncated: false, invalid: true };
}

/**
 * Role of a raw message without full normalization (cheap filtering/counting).
 * @param raw - Unvalidated message
 */
export function roleOf(raw: unknown): string {
  const role = (raw as { role?: unknown } | null)?.role;
  return typeof role === "string" ? role : "unknown";
}
