/**
 * Message Handler --- KSA-210
 * Dispatches incoming webview messages to the appropriate engine actions.
 * The per-case handlers live in ./message-handler/ (SA4E-454 m3: 200-line /
 * 20-SLOC file limits): handlers.ts (simple + tab/IO cases), user-message.ts
 * (chat:userMessage incl. the `/compact` command), compact-command.ts.
 */

import { debugLog } from "../debug-logger";
import { PiWorkflowAdapter } from "../pi-workflow";
import { ChatWebviewToExtMessage, ChatExtToWebviewMessage, AutopilotMode } from "./message-protocol";
import { handleChatHistory, handleReady, type HandlerCtx } from "./message-handler/handlers-common";
import { handleSimpleCase } from "./message-handler/handlers-simple";
import { handleTabAndIoCase } from "./message-handler/handlers-tab-io";
import { handleUserMessage, type UserMessageDeps } from "./message-handler/user-message";
import {
  handleSteerQueueCase, isSubagentTabHost, runDequeuedTurn, type SteerQueueDeps,
} from "./message-handler/handlers-steer-queue";
import { TurnSteerBuffer } from "./turn-steer-buffer";
import { TurnQueueManager } from "./turn-queue-manager";
import { extractFileContextRefs, extractTurnImages } from "./attachment-adapter";
import type { ContextUsageTracker } from "./context-usage-tracker";
import { wirePeerApprovalBridge } from "./peer-approval-bridge";
import { wireSandboxApprovalBridge } from "./sandbox-approval-bridge";
import { wirePeerInboundBridge } from "./peer-inbound-bridge";

export class MessageHandler {
  private currentModel: string = "auto";
  private currentMode: AutopilotMode = "autopilot";
  private hookedEngine: PiWorkflowAdapter | undefined;
  readonly steerBuffer: TurnSteerBuffer;
  readonly queueManager: TurnQueueManager;

  constructor(
    private readonly getEngine: () => PiWorkflowAdapter,
    private readonly sendToWebview: (msg: ChatExtToWebviewMessage) => void,
    private readonly workspaceRoot: string,
    private readonly onPickContext?: (contextType: string) => void,
    private readonly onPickAttachment?: () => void,
    private readonly onApplyCode?: (code: string, filePath?: string) => void,
    private readonly onInsertCode?: (code: string) => void,
    private readonly onSetModel?: (model: string) => void,
    private readonly onTurnComplete?: () => void | Promise<void>,
    private readonly onReady?: () => void,
    // SA4E-454 m3 Bug #6: /compact needs the tracker (gauge refresh) + window.
    private readonly getTracker?: () => ContextUsageTracker,
    private readonly getMaxTokens?: () => number | undefined,
    // SA4E-454 m3 review P1: Clear Chat / tab:close reset tracker + flags.
    private readonly getFlags?: () => import("./chat-panel-provider/counted-flags").CountedFlags,
    // SA4E-454 dot 8.3: the real provider switch of an explicit chat:setModel.
    private readonly getSecrets?: () => import("vscode").SecretStorage | undefined,
    private readonly getGlobalState?: () => import("vscode").Memento | undefined,
    private readonly onAfterModelSwitch?: () => void,
  ) {
    // S-02(b): one bridge per handler — peer pending events reach the SAME chat:toolApprovalPending loop.
    wirePeerApprovalBridge(this.sendToWebview);
    // sandbox_exec DANGEROUS_ARG_FORBIDDEN → inline Allow once / Deny card in the chat.
    wireSandboxApprovalBridge(this.sendToWebview);
    // SA4E-369 AC4: receiving-tab visibility (badge + [Peer inbound] prefix + reply row).
    wirePeerInboundBridge(this.sendToWebview);
    this.steerBuffer = new TurnSteerBuffer(this.sendToWebview);
    this.queueManager = new TurnQueueManager(this.sendToWebview);
  }

  async handle(msg: ChatWebviewToExtMessage): Promise<void> {
    debugLog(` MessageHandler.handle: type="${msg.type}"`);
    this.ensureEngineHooks();
    if (await this.handleCore(msg)) return;
    if (await handleSteerQueueCase(msg, this.steerQueueDeps())) return;
    if (await handleSimpleCase(msg, this.ctx())) return;
    await handleTabAndIoCase(msg, this.ctx());
  }

  private ensureEngineHooks(): void {
    const engine = this.getEngine() as PiWorkflowAdapter & { setSteerQueueHooks?: (h: unknown) => void };
    if (!engine || this.hookedEngine === engine || typeof engine.setSteerQueueHooks !== "function") return;
    this.hookedEngine = engine;
    engine.setSteerQueueHooks({
      drainPendingSteers: (tabId: string) => this.buildDrainedSteerBatch(tabId),
      onTurnSettled: (tabId: string, reason: "normal" | "user_stop" | "fatal_error") => this.onEngineTurnSettled(tabId, reason),
    });
  }

  private buildDrainedSteerBatch(tabId: string) {
    const drained = this.steerBuffer.drainAtSafeBoundary(tabId);
    if (!drained) return undefined;
    const text = drained.steers.map((s) => {
      const refs = extractFileContextRefs(s.attachments, this.workspaceRoot);
      const refText = refs.map((r) => r.content ?? `[Attached file: ${r.label}]`).join("\n");
      return refText ? `${s.text}\n${refText}` : s.text;
    }).join("\n\n");
    const images = drained.steers.flatMap((s) => extractTurnImages(s.attachments) ?? []);
    return { text, ...(images.length > 0 ? { images } : {}), onInjected: drained.onInjected, onFailed: drained.onFailed };
  }

  private onEngineTurnSettled(tabId: string, reason: "normal" | "user_stop" | "fatal_error"): void {
    this.steerBuffer.drainToQueueHead(tabId, (id, items) => this.queueManager.prependFallbackItems(id, items));
    const next = this.queueManager.tryDequeueNext(tabId, reason);
    if (next) void runDequeuedTurn(next, this.steerQueueDeps());
  }

  /** The cases that need the full class surface (history / ready / user message). */
  private async handleCore(msg: ChatWebviewToExtMessage): Promise<boolean> {
    switch (msg.type) {
      case "chat:chatHistory":
        handleChatHistory(this.ctx());
        return true;
      case "ready":
      case "refresh":
        await handleReady(this.ctx());
        return true;
      case "chat:userMessage": {
        const m = msg as any;
        if (isSubagentTabHost(m.tabId)) {
          this.sendToWebview({ type: "chat:error", code: "TAB_READONLY", message: "Subagent tab is read-only.", retryable: false });
          return true;
        }
        await handleUserMessage(m.text, m.context, m.tabId, this.userDeps(), m.attachments);
        return true;
      }
      default:
        return false;
    }
  }

  /** The optional (injected) collaborators of the ctx (dot 8.3 split ≤20 SLOC). */
  private optionalCtx(): Partial<HandlerCtx> {
    return {
      ...(this.getTracker ? { getTracker: this.getTracker } : {}),
      ...(this.getFlags ? { getFlags: this.getFlags } : {}),
      ...(this.getSecrets ? { getSecrets: this.getSecrets } : {}),
      ...(this.getGlobalState ? { getGlobalState: this.getGlobalState } : {}),
      ...(this.onAfterModelSwitch ? { onAfterModelSwitch: this.onAfterModelSwitch } : {}),
    };
  }

  /** The HandlerCtx view of this handler for the extracted case handlers. */
  private ctx(): HandlerCtx {
    return {
      getEngine: this.getEngine,
      sendToWebview: this.sendToWebview,
      workspaceRoot: this.workspaceRoot,
      getCurrentModel: () => this.currentModel,
      getCurrentMode: () => this.currentMode,
      setCurrentModel: (m) => { this.currentModel = m; },
      setCurrentMode: (m) => { this.currentMode = m; },
      onPickContext: this.onPickContext,
      onPickAttachment: this.onPickAttachment,
      onApplyCode: this.onApplyCode,
      onInsertCode: this.onInsertCode,
      onSetModel: this.onSetModel,
      onTurnComplete: this.onTurnComplete,
      onReady: this.onReady,
      steerBuffer: this.steerBuffer,
      queueManager: this.queueManager,
      isSubagentTab: isSubagentTabHost,
      ...this.optionalCtx(),
    };
  }

  private steerQueueDeps(): SteerQueueDeps {
    return {
      ...this.ctx(),
      steerBuffer: this.steerBuffer,
      queueManager: this.queueManager,
      userDeps: () => this.userDeps(),
      isSubagentTab: isSubagentTabHost,
    };
  }

  /** ctx() + the /compact collaborators. */
  private userDeps(): UserMessageDeps {
    return {
      ...this.ctx(),
      ...(this.getTracker ? { getTracker: this.getTracker } : {}),
      ...(this.getMaxTokens ? { getMaxTokens: this.getMaxTokens } : {}),
    };
  }
}
