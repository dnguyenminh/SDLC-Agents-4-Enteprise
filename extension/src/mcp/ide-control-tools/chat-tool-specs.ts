/**
 * ide_current_chat* tool specs — read-only access to the SDLC Chat tabs of
 * the current IDE (persisted by the chat panel's StateManager), so agents
 * can list, page through and search chat sessions for quality analysis.
 * Tools are hidden:true (discoverable via find_tools).
 */
import type { z } from "zod";
import { loadChatStateSnapshot } from "../../chat-panel/chat-state-source";
import { GetTabArgsSchema, ListTabsArgsSchema, SearchArgsSchema } from "./models/chat-tool-models";
import { getTabPage, listTabs, searchMessages } from "./services/chat-tab-query";
import type { IdeToolSpec } from "./types";

/**
 * Validate tool args with zod.
 * @throws Error listing every invalid field
 */
function parseArgs<T extends z.ZodTypeAny>(schema: T, args: Record<string, unknown>): z.infer<T> {
  const result = schema.safeParse(args ?? {});
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".") || "args"}: ${i.message}`);
    throw new Error(`Invalid arguments — ${issues.join("; ")}`);
  }
  return result.data;
}

const PAGING = {
  offset: { type: "number", description: "Skip this many items (default 0)" },
  limit: { type: "number", description: "Max items to return" },
};

export const CHAT_TOOL_SPECS: IdeToolSpec[] = [
  {
    name: "ide_current_chatListTabs",
    description:
      "List SDLC Chat tabs of the current IDE (id, name, message/role counts, tokens, engineRunId, parentTabId, archived, active, first/last timestamp). No message bodies. Returns savedAt = when the state was last persisted.",
    handler: async (_, a) => listTabs(await loadChatStateSnapshot(), parseArgs(ListTabsArgsSchema, a)),
    inputSchema: {
      type: "object",
      properties: {
        nameContains: { type: "string", description: "Case-insensitive tab-name filter" },
        parentTabId: { type: "string", description: "Only worker tabs spawned by this tab" },
        includeArchived: { type: "boolean", description: "Include archived tabs (default true)" },
        ...PAGING,
      },
      required: [],
    },
  },
  {
    name: "ide_current_chatGetTab",
    description:
      "Get one page of an SDLC Chat tab's messages as plain text (user/assistant/thinking/tool/agent-link/peer-*). index = position in the full tab; nextOffset = null on the last page. Long texts are cut at maxChars.",
    handler: async (_, a) => getTabPage(await loadChatStateSnapshot(), parseArgs(GetTabArgsSchema, a)),
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "string", description: "Tab id from ide_current_chatListTabs" },
        role: { type: "string", description: "Only messages of this role (e.g. assistant, tool, user)" },
        maxChars: { type: "number", description: "Max chars per message text (default 2000, 100-20000)" },
        ...PAGING,
      },
      required: ["tabId"],
    },
  },
  {
    name: "ide_current_chatSearch",
    description:
      "Case-insensitive text search over SDLC Chat messages in all tabs (or one tab). Returns tabId, tabName, message index, role and a snippet around each hit.",
    handler: async (_, a) => searchMessages(await loadChatStateSnapshot(), parseArgs(SearchArgsSchema, a)),
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Text to find" },
        tabId: { type: "string", description: "Restrict to one tab" },
        role: { type: "string", description: "Restrict to one role" },
        limit: { type: "number", description: "Max hits (default 50, max 200)" },
        contextChars: { type: "number", description: "Snippet width (default 300)" },
      },
      required: ["query"],
    },
  },
];
