/**
 * Chat Panel — Message Handler from Extension
 * Single window "message" listener dispatching every chat:* / tab:*
 * / serverStatus message to the module functions on window.ChatState.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  var vscode = S.vscode;
  var autopilotToggle = S.autopilotToggle;
  var approveBtn = S.approveBtn;
  var rejectBtn = S.rejectBtn;

  window.addEventListener("message", function (event) {
    var msg = event.data;
    if (!msg || !msg.type) return;

    switch (msg.type) {
      case "chat:streamChunk":
      case "chat:streamComplete":
      case "chat:toolCall":
      case "chat:toolCallUpdate":
        // SA4E-381 Issue 2+3: single choke point — active tab renders live;
        // background tab buffers model + pill counters (zero DOM to viewed tab).
        S.routeStreamEvent(msg);
        if (msg.type === "chat:streamComplete" && S.getMessageTargetTabId(msg) === S.activeTabId && S.dismissPendingToolApprovalCards) {
          S.dismissPendingToolApprovalCards("Turn ended");
        }
        break;
      case "chat:graphUpdate":
        break;
      case "chat:approvalRequest":
        S.renderApprovalCard(msg.checkpoint);
        break;
      case "chat:chatHistory":
        S.renderChatHistory(msg.messages);
        break;
      case "chat:pipelineStatus":
        S.handlePipelineStatus(msg);
        break;
      case "chat:resumePrompt":
        S.renderResumePrompt(msg);
        break;
      case "chat:error":
        // SA4E-391 cross-tab routing: render into the origin tab's model; only
        // clear the (shared, viewed-tab) working bar when the error belongs to
        // the tab on screen — a background tab's error must not stop the active
        // tab's spinner.
        S.renderError(msg);
        if (S.getMessageTargetTabId(msg) === S.activeTabId && S.dismissPendingToolApprovalCards) {
          S.dismissPendingToolApprovalCards("Cancelled");
        }
        // SA4E-454: the turn ended in error — clear the running mark for THAT tab
        // so a stale #stop-btn / Working bar does not resurrect on refresh.
        var errTabId = S.getMessageTargetTabId(msg);
        if (errTabId && S.tabRunning) {
          S.tabRunning[errTabId] = false;
          if (S.updateTabRunningBadge) S.updateTabRunningBadge(errTabId);
        }
        if (errTabId === S.activeTabId) S.setWorking(false);
        break;
      case "chat:peerInbound":
        // SA4E-369 AC4: a peer task arrived in tab msg.tabId — badge + prefix row.
        try { S.handlePeerInbound(msg); } catch (e) {
          vscode.postMessage({ type: "chat:debugLog", text: "handlePeerInbound ERROR: " + e.message });
        }
        break;
      case "chat:peerTurnSettled":
        // SA4E-369 AC4: the receiving tab's auto-run turn settled — reply row.
        try { S.handlePeerTurnSettled(msg); } catch (e) {
          vscode.postMessage({ type: "chat:debugLog", text: "handlePeerTurnSettled ERROR: " + e.message });
        }
        break;
      case "chat:peerActivity":
        // SA4E-445: the live sub-agent activity of ONE spawn — the block below
        // the spawn tool call in the PARENT tab.
        try { S.handlePeerActivity(msg); } catch (e) {
          vscode.postMessage({ type: "chat:debugLog", text: "handlePeerActivity ERROR: " + e.message });
        }
        break;
      case "chat:peerReplyHydrated":
        // SA4E-445 Z5: the FULL inbound reply of ONE sub-agent (the user sees
        // the whole report + a 1-click jump to the child tab).
        try { S.handlePeerReplyHydrated(msg); } catch (e) {
          vscode.postMessage({ type: "chat:debugLog", text: "handlePeerReplyHydrated ERROR: " + e.message });
        }
        break;
      case "chat:createTab":
        // SA4E-445: extension → webview tab creation (peer_spawn_tab headless:false).
        try { S.createTabFromHost(msg); } catch (e) {
          vscode.postMessage({ type: "chat:debugLog", text: "createTabFromHost ERROR: " + e.message });
        }
        break;
      case "chat:closeTab":
        // SA4E-445: extension → webview tab close (peer_close_tab).
        try { S.closeTabFromHost(msg.tabId || (msg.payload && msg.payload.tabId)); } catch (e) {
          vscode.postMessage({ type: "chat:debugLog", text: "closeTabFromHost ERROR: " + e.message });
        }
        break;
      case "chat:clearAllHistory":
        // SA4E-445: the host wiped the persisted state + the engine histories
        // — the webview drops its own copy (tabs + messages).
        try { S.clearAllHistory(); } catch (e) {
          vscode.postMessage({ type: "chat:debugLog", text: "clearAllHistory ERROR: " + e.message });
        }
        break;
      case "chat:contextPicked":
        // SA4E-391 multimodal: an image picked from the file dialog is an
        // attachment (pixels for a vision model), NOT a text context chip —
        // adding it as a context chip would send its path as text. Route
        // images only to the attachment list; everything else keeps both.
        if (msg.item && msg.item.type === "image" && msg.item.dataUrl) {
          S.addFileReference(msg.item);
        } else {
          S.addContextChip(msg.item);
          S.addFileReference(msg.item);
        }
        break;
      case "chat:configUpdate":
        // System-driven (config): update label/global only. Seed the active
        // tab's model if it has none yet, but never clobber a tab's own choice.
        S.setModel(msg.model, false);
        S.seedActiveTabModel(msg.model);
        if (msg.mode) {
          S.currentMode = msg.mode;
          autopilotToggle.classList.toggle("on", msg.mode === "autopilot");
        }
        break;
      case "chat:models":
        S.availableModels = Array.isArray(msg.models) ? msg.models : [];
        S.supportsAuto = msg.supportsAuto !== false;
        // SA4E-454 dot 8 Muc 5: remember the provider BEFORE buildPickerModels()
        // runs, so the popup groups/labels correctly even when the host omits
        // per-model provider fields.
        S.currentProvider = msg.provider || S.currentProvider || "";
        S.renderModelDropdown();
        // SA4E-390 AC6: keep the Model Picker popup in sync when it exists.
        if (S.modelPicker && S._modelPickerCreated && S.buildPickerModels) {
          S.modelPicker.setModels(S.buildPickerModels());
        }
        // SA4E-391: the server now dictates whether "auto" exists. If a tab
        // was saved with model "auto" (stale, or from before the server
        // dropped auto) but the server does NOT advertise "auto", coerce the
        // tab to the first real model so it never shows a phantom "auto".
        var firstReal = S.availableModels.length > 0 ? S.availableModels[0].id : null;
        if (!S.supportsAuto && firstReal) {
          for (var ti = 0; ti < S.tabs.length; ti++) {
            if (S.tabs[ti].model === "auto") S.tabs[ti].model = firstReal;
          }
        }
        // Prefer the active tab's own model; otherwise fall back to the host's
        // selection / auto / first model. System-driven → do NOT clobber tabs.
        var activeTab = S.getTab(S.activeTabId);
        if (activeTab && activeTab.model) {
          S.setModel(activeTab.model, false);
        } else if (msg.selected) {
          S.setModel(msg.selected, false); S.seedActiveTabModel(msg.selected);
        } else if (S.supportsAuto) {
          S.setModel("auto", false); S.seedActiveTabModel("auto");
        } else if (S.availableModels.length > 0) {
          S.setModel(S.availableModels[0].id, false); S.seedActiveTabModel(S.availableModels[0].id);
        }
        break;
      case "chat:workingStatus":
        if (msg.tabId) { S.tabRunning[msg.tabId] = msg.working; S.tabLabel[msg.tabId] = msg.label || ""; }
        // SA4E-445: working:false = the turn is done — clear the running marker.
        if (msg.tabId && msg.working === false) {
          var doneTab = S.getTab ? S.getTab(msg.tabId) : null;
          if (doneTab && doneTab.engineRunId) {
            doneTab.engineRunId = null; delete doneTab.engineRunId;
            if (S.saveStateToDisk) S.saveStateToDisk();
          }
        }
        // SA4E-445 UI: in-place badge update (no full rebuild) — the tab bar
        // must stay responsive while a tab is processing.
        if (msg.tabId && S.updateTabRunningBadge) S.updateTabRunningBadge(msg.tabId);
        S.refreshWorkingBar(); // bar reflects ONLY the viewed tab
        break;
      case "chat:loopState":
        if (S.updateLoopState) S.updateLoopState(msg);
        break;
      case "chat:toolApprovalPending":
        // SA4E-381 routing: the approval bar is the VIEWED tab's chrome —
        // a background tab's gated tool must not hijack it.
        if (S.getMessageTargetTabId(msg) === S.activeTabId) {
          // Fix J: a tool is blocked on consent — show Approve/Reject on the bar.
          // A sandbox_exec approval carries detail ⇒ inline 5-choice card in the chat.
          if (msg.detail && S.renderToolApprovalCard) { S.renderToolApprovalCard(msg); break; }
          S.pendingApproval = { toolId: msg.toolId, toolName: msg.toolName };
          S.setWorking(true, "Waiting approval: " + msg.toolName);
          approveBtn.style.display = "inline-flex";
          rejectBtn.style.display = "inline-flex";
        }
        break;
      case "chat:nodeDetails":
        break;
      case "serverStatus":
        S.updateServerStatus(msg.status);
        if (S.updateSidebarServerStatus) S.updateSidebarServerStatus(msg.status);
        break;
      case "chat:mcpServers":
        // SA4E-391: full MCP server list for the sidebar.
        if (S.renderMcpServers) S.renderMcpServers(msg.servers);
        break;
      case "chat:harnessConfig":
        if (S.updateHarnessConfig) S.updateHarnessConfig(msg);
        break;
      case "chat:jobsState":
        if (S.updateJobsState) S.updateJobsState(msg.jobs);
        break;
      case "tab:updated":
        S.handleTabsUpdated(msg.payload);
        break;
      case "tab:contextUpdate":
        console.log("[chat.js] tab:contextUpdate received:", JSON.stringify(msg.payload));
        S.handleContextUpdate(msg.payload);
        break;
      case "chat:steeringLoaded":
        S.renderSteeringRules(msg.rules);
        break;
      case "chat:agentsLoaded":
        S.populateSlashAgents(msg.agents);
        break;
      case "chat:skillsLoaded":
        S.populateSlashSkills(msg.skills);
        break;
      case "chat:hookTriggered":
        S.renderHookBadge(msg.hook);
        break;
      case "chat:engineEvent":
        if (S.handleEngineEvent) S.handleEngineEvent(msg);
        break;
      case "chat:steerStatus":
        if (S.handleSteerStatus) S.handleSteerStatus(msg);
        break;
      case "chat:queueState":
        if (S.handleQueueState) S.handleQueueState(msg);
        break;
      case "chat:engineResync":
        if (S.handleEngineResync) S.handleEngineResync(msg);
        break;
    }
  });
})();
