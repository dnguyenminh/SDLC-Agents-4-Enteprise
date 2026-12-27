/**
 * MessageHandler — the chat:userMessage path, split out of message-handler.ts
 * (SA4E-454 m3 size limits). SA4E-454 m3 Bug #6: `/compact [instructions]`
 * is intercepted HERE, before anything reaches the LLM.
 */
import { debugLog } from "../../debug-logger";
import { buildEnrichedText, routeUserMessage } from "../message-routing";
import {
  autoResolveSkillContext,
  isPlainChat,
  resolveAutoSkillContextWindow,
  resolveSkillContext,
} from "./skill-context";
import { resolveWorkspaceContext } from "./workspace-context";
import { tryHandleCompactCommand } from "./compact-command";
import type { HandlerCtx } from "./handlers-common";
import type { ContextUsageTracker } from "../context-usage-tracker";
import type { AttachmentItem } from "../message-protocol";
import { extractFileContextRefs, extractTurnImages, resolveDelegationOnly } from "../attachment-adapter";

/** HandlerCtx + the /compact collaborators (tracker + resolved window). */
export interface UserMessageDeps extends HandlerCtx {
  getTracker?: () => ContextUsageTracker;
  getMaxTokens?: () => number | undefined;
}

type ContextItem = { type: string; label: string; path?: string; content?: string };

interface ResolvedMessage {
  finalText: string;
  enrichedText: string;
  stats: string;
}

/** Skill/workspace resolution + slash stripping — the LLM prompt is built here. */
async function resolveUserMessageText(deps: UserMessageDeps, text: string, context?: ContextItem[]): Promise<ResolvedMessage> {
  const engine = deps.getEngine();
  const skillCtx = resolveSkillContext(deps.workspaceRoot, text);
  const contextWindow = isPlainChat(text) ? await resolveAutoSkillContextWindow(engine) : undefined;
  const autoCtx = isPlainChat(text) ? autoResolveSkillContext(deps.workspaceRoot, text, { contextWindow }) : [];
  const mergedSkills = [...skillCtx];
  for (const a of autoCtx) { if (!mergedSkills.some(e => e.label === a.label)) mergedSkills.push(a); }
  const mergedContext = context ? [...context, ...mergedSkills] : mergedSkills;
  let strippedText = text;
  for (const s of skillCtx) {
    strippedText = strippedText.replace(new RegExp("/skill:" + s.label + "\\b", "g"), "");
    strippedText = strippedText.replace(new RegExp("/" + s.label + "\\b", "g"), "");
  }
  strippedText = strippedText.replace(/\s{2,}/g, " ").trim();
  const finalText = strippedText.length > 0 ? strippedText : "Please follow the provided skill instructions.";
  const wsCtx = await resolveWorkspaceContext(finalText, mergedContext);
  const allContext = [...mergedContext, ...wsCtx];
  const stats = `context: ${allContext.length} items, explicitSkills: ${skillCtx.length}, autoSkills: ${autoCtx.length}, workspace: ${wsCtx.length}`;
  return { finalText, enrichedText: buildEnrichedText(finalText, allContext), stats };
}

/** Fire the promptSubmit hook — hook failures must never break the turn. */
async function firePromptSubmitHook(deps: UserMessageDeps, finalText: string): Promise<void> {
  try {
    const engine = deps.getEngine();
    await engine.hookEngine.firePromptSubmit(finalText, engine.getStreamHandler());
  } catch (hookErr) {
    debugLog(`[MessageHandler] promptSubmit hook error (non-fatal): ${(hookErr as Error).message}`);
  }
}

/** chat:userMessage — `/compact` command first, then the normal LLM turn path. */
export async function handleUserMessage(
  text: string,
  context: ContextItem[] | undefined,
  tabId: string | undefined,
  deps: UserMessageDeps,
  attachments?: AttachmentItem[],
): Promise<void> {
  // SA4E-454 m3 Bug #6: `/compact [instructions]` is a COMMAND, never an LLM prompt.
  const handled = await tryHandleCompactCommand(text, tabId, {
    workspaceRoot: deps.workspaceRoot,
    getEngine: deps.getEngine,
    sendToWebview: deps.sendToWebview,
    ...(deps.getTracker ? { getTracker: deps.getTracker } : {}),
    ...(deps.getMaxTokens ? { getMaxTokens: deps.getMaxTokens } : {}),
  });
  if (handled) return;
  const fileRefs = extractFileContextRefs(attachments, deps.workspaceRoot);
  const mergedContext = fileRefs.length > 0 ? [...(context ?? []), ...fileRefs] : context;
  const { finalText, enrichedText, stats } = await resolveUserMessageText(deps, text, mergedContext);
  const images = extractTurnImages(attachments);
  const delegationOnly = resolveDelegationOnly(tabId, images);
  debugLog(` handleUserMessage: "${finalText.slice(0, 80)}" (${stats})`);
  deps.sendToWebview({ type: "chat:workingStatus", working: true, label: "Working...", ...(tabId ? { tabId } : {}) });
  await firePromptSubmitHook(deps, finalText);
  await routeUserMessage(finalText, enrichedText, deps.getEngine, deps.sendToWebview, deps.onTurnComplete, images, delegationOnly, tabId);
}
