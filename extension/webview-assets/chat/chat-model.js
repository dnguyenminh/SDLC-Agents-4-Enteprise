/**
 * Chat Panel — Model Selector (KSA-237)
 * Model dropdown rendering (name + rate badge), label resolution with
 * local-model path shortening, selection handling. Reads/writes
 * window.ChatState (availableModels, supportsAuto, currentModel).
 *
 * SA4E-390 AC6 (restored in SA4E-454 dot 8 — commit 3061986b had overwritten
 * this file with the old KSA-237 version and dropped the `explicit` flag):
 * clicking #model-btn opens the full Model Picker popup (model-picker-popup.js)
 * when available, and only falls back to the legacy inline dropdown when the
 * popup module is not loaded.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  var vscode = S.vscode;
  var modelBtn = S.modelBtn;
  var modelLabel = S.modelLabel;
  var modelDropdown = S.modelDropdown;
  var contextMenu = S.contextMenu;

  // Available models are populated dynamically from the extension
  // (chat:models message) based on the configured SDLC provider.

  // === Model Selector ===
  // SA4E-390 AC6: open the full Model Picker popup (search / recent / grouped
  // list / Free badge) when available; fall back to the legacy inline dropdown.
  modelBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    contextMenu.classList.add("hidden");
    if (S.modelPicker) {
      if (!S._modelPickerCreated) {
        S.modelPicker.createPopup();
        S._modelPickerCreated = true;
      }
      S.modelPicker.setModels(buildPickerModels());
      S.modelPicker.open(modelBtn);
      return;
    }
    modelDropdown.classList.toggle("hidden");
  });

  /**
   * Shape S.availableModels for the picker: it groups by provider and shows a
   * Free badge, so ensure provider + isFree are present (derived from the
   * active provider + rateMultiplier when the host did not supply them).
   */
  function buildPickerModels() {
    var provider = S.currentProvider || "";
    var list = [];
    for (var i = 0; i < S.availableModels.length; i++) {
      var m = S.availableModels[i];
      list.push({
        id: m.id,
        name: m.name || m.id,
        provider: m.provider || provider,
        providerId: m.providerId || provider,
        // SA4E-454 dot 8.3: the owning profile id (multi-provider picker) —
        // only set when the host sent it; never guessed here.
        profileId: m.profileId || undefined,
        isFree: m.isFree === true || m.rateMultiplier === 0,
        rateMultiplier: m.rateMultiplier,
      });
    }
    return list;
  }
  // Expose so chat-inbox.js can refresh the picker when chat:models arrives.
  S.buildPickerModels = buildPickerModels;

  // Delegate clicks on dynamically-rendered model buttons.
  modelDropdown.addEventListener("click", function (e) {
    var btn = e.target.closest ? e.target.closest("button[data-model]") : null;
    if (!btn) return;
    var model = btn.getAttribute("data-model");
    S.setModel(model);
    modelDropdown.classList.add("hidden");
    // Explicit user pick → host updates this tab's peer capability.
    vscode.postMessage({ type: "chat:setModel", model: model, explicit: true });
  });

  S.renderModelDropdown = function () {
    modelDropdown.innerHTML = "";
    if (S.supportsAuto) {
      modelDropdown.appendChild(makeModelButton({ id: "auto", name: "Auto" }));
    }
    for (var i = 0; i < S.availableModels.length; i++) {
      modelDropdown.appendChild(makeModelButton(S.availableModels[i]));
    }
    // Reflect current selection
    var allBtns = modelDropdown.querySelectorAll("button");
    for (var j = 0; j < allBtns.length; j++) {
      allBtns[j].classList.toggle("active", allBtns[j].getAttribute("data-model") === S.currentModel);
    }
  };

  /** Append the KSA-237 rate badge (Free / N Credits) to a model button. */
  function appendRateBadge(btn, model) {
    if (typeof model.rateMultiplier !== "number") return;
    var badge = document.createElement("span");
    badge.className = "model-rate-badge";
    if (model.rateMultiplier === 0) {
      badge.textContent = "Free";
      badge.classList.add("rate-free");
    } else {
      badge.textContent = model.rateMultiplier + (model.rateMultiplier === 1 ? " Credit" : " Credits");
    }
    btn.appendChild(badge);
  }

  function makeModelButton(model) {
    var btn = document.createElement("button");
    btn.setAttribute("data-model", model.id);
    var nameSpan = document.createElement("span"); // KSA-237: name + rate badge like Kiro IDE
    nameSpan.className = "model-item-name";
    nameSpan.textContent = model.name;
    btn.appendChild(nameSpan);
    appendRateBadge(btn, model);
    if (model.description) {
      var desc = document.createElement("span");
      desc.className = "model-item-desc";
      desc.textContent = model.description;
      btn.appendChild(desc);
    }
    return btn;
  }

  /** KSA-237 compact rate suffix for the button label (" (Free)" / " (2x)"). */
  function rateSuffixFor(entry) {
    if (typeof entry.rateMultiplier !== "number" || entry.rateMultiplier === 1) return "";
    return entry.rateMultiplier === 0 ? " (Free)" : " (" + entry.rateMultiplier + "x)";
  }

  /** Local models with long paths show just the filename (no .gguf). */
  function shortLocalName(model) {
    var shortName = model;
    if (model.indexOf("/") !== -1 || model.indexOf("\\") !== -1) {
      var parts = model.replace(/\\/g, "/").split("/");
      shortName = parts[parts.length - 1] || parts[parts.length - 2] || model;
    }
    return shortName.replace(/\.gguf$/i, "");
  }

  function labelForModel(model) {
    // SA4E-391: "auto" is resolved by the LLM server per request — we cannot
    // know the concrete model locally, so label it clearly as server-routed.
    if (model === "auto") return "Auto (server-routed)";
    for (var i = 0; i < S.availableModels.length; i++) {
      if (S.availableModels[i].id === model) {
        return S.availableModels[i].name + rateSuffixFor(S.availableModels[i]);
      }
    }
    return shortLocalName(model);
  }

  /**
   * Update the model UI + global current model. `persistToTab` (default true)
   * stores the choice on the ACTIVE tab so each tab remembers its own model
   * (SA4E-391 per-tab model). System-driven calls (chat:models/configUpdate on
   * init) pass false to avoid clobbering a tab that already has a saved model.
   */
  S.setModel = function (model, persistToTab) {
    S.currentModel = model;
    if (persistToTab !== false) {
      var tab = S.getTab(S.activeTabId);
      if (tab) tab.model = model;
    }
    modelLabel.textContent = labelForModel(model);
    // Tooltip: explain "auto" (server picks the concrete model each turn);
    // otherwise show the full model id/path on hover.
    modelBtn.title = (model === "auto")
      ? "Auto — the LLM server chooses the concrete model for each request. Pick a specific model to control it."
      : model;
    var allBtns = modelDropdown.querySelectorAll("button");
    for (var i = 0; i < allBtns.length; i++) {
      allBtns[i].classList.toggle("active", allBtns[i].getAttribute("data-model") === model);
    }
  };

  /**
   * Apply the active tab's saved model to the UI + host. Called on tab switch:
   * each tab drives the single host engine config while it is active, so the
   * host always uses the viewed tab's model. Falls back to the current global
   * model when the tab has no saved choice yet.
   */
  S.applyTabModel = function (tab) {
    if (!tab) return;
    // SA4E-454 dot 8.7.1 P0 #1: right after a Reload Window the webview may not
    // have received chat:models from the host yet, so S.currentModel is still
    // "auto". Pinning tab.model = "auto" + posting setModel("auto") would wipe
    // the engine's real configured model (snap-back to models[0]). Do nothing
    // until a real model is known.
    if (!tab.model && S.currentModel === "auto") return;
    var model = tab.model || S.currentModel || "auto";
    if (!tab.model) tab.model = model;
    S.setModel(model, false);
    // SA4E-391: a tab SWITCH tells the host which model is active for the next
    // turn, but it must NOT rewrite the switched tab's peer capability — a
    // passive switch sending "auto" was clobbering a tab's picked vision model
    // in the registry. `explicit:false` → host updates engine model only.
    vscode.postMessage({ type: "chat:setModel", model: model, explicit: false });
  };

  /** Seed the active tab's model if it has none yet (never overwrites). */
  S.seedActiveTabModel = function (model) {
    var tab = S.getTab(S.activeTabId);
    if (tab && !tab.model && model) tab.model = model;
  };
})();
