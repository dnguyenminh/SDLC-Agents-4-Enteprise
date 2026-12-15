/**
 * Chat Panel — Tab Bar Event Bindings (KSA-240)
 * Tab click/dblclick/close bindings, inline rename editor, add button,
 * keyboard shortcuts. Reads/writes window.ChatState.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  var tabBar = S.tabBar;
  var tabAddBtn = S.tabAddBtn;

  S.bindTabEvents = function () {
    var tabItems = tabBar.querySelectorAll(".tab-item");
    for (var i = 0; i < tabItems.length; i++) {
      (function(item) {
        // Click to switch — SA4E-454 dot 8.1 Muc 3: the bar shows ROOT tabs;
        // clicking a root returns to its last viewed subagent (master-detail).
        item.addEventListener("click", function(e) {
          if (e.target.classList.contains("tab-close")) return;
          var id = this.getAttribute("data-tab-id");
          var root = S.getTab(id);
          var target = (root && !root.parentTabId && S.lastViewedByRoot)
            ? (S.lastViewedByRoot[id] || id)
            : id;
          S.switchToTab(target);
        });
        // Double-click to rename
        item.addEventListener("dblclick", function(e) {
          e.preventDefault();
          var tabId = this.getAttribute("data-tab-id");
          startRename(this, tabId);
        });
      })(tabItems[i]);
    }
    // Close buttons
    var closeBtns = tabBar.querySelectorAll(".tab-close");
    for (var c = 0; c < closeBtns.length; c++) {
      (function(btn) {
        btn.addEventListener("click", function(e) {
          e.stopPropagation();
          var id = this.getAttribute("data-tab-id");
          S.closeTab(id);
        });
      })(closeBtns[c]);
    }
  };

  function startRename(tabEl, tabId) {
    var labelEl = tabEl.querySelector(".tab-label");
    var currentName = labelEl.textContent;
    var input = document.createElement("input");
    input.type = "text";
    input.className = "tab-rename-input";
    input.value = currentName;
    input.maxLength = 30;
    labelEl.style.display = "none";
    tabEl.insertBefore(input, labelEl);
    input.focus();
    input.select();

    function finishRename() {
      var val = input.value.trim();
      if (val) S.renameTab(tabId, val);
      input.remove();
      labelEl.style.display = "";
      var tab = S.getTab(tabId);
      if (tab) labelEl.textContent = tab.name;
    }

    input.addEventListener("blur", finishRename);
    input.addEventListener("keydown", function(e) {
      if (e.key === "Enter") { e.preventDefault(); finishRename(); }
      if (e.key === "Escape") { input.remove(); labelEl.style.display = ""; }
    });
  }

  // Tab add button
  tabAddBtn.addEventListener("click", function() {
    S.createNewTab();
  });

  // SA4E-454 dot 8: horizontal wheel scrolling on the tab bar (it overflows
  // at MAX_TABS=24 now) — vertical wheel becomes horizontal scroll.
  if (tabBar) {
    tabBar.addEventListener("wheel", function(e) {
      if (e.deltaY !== 0) { tabBar.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });
  }

  // SA4E-454 dot 8.1 Muc 3: the archived-tabs popover is GONE — archived tabs
  // are reachable via the subagent rail / nav links instead.

  // Keyboard shortcuts for tabs
  document.addEventListener("keydown", function(e) {
    // Ctrl+Shift+T = new tab
    if (e.ctrlKey && e.shiftKey && e.key === "T") {
      e.preventDefault();
      S.createNewTab();
    }
    // Ctrl+W = close tab
    if (e.ctrlKey && !e.shiftKey && e.key === "w") {
      e.preventDefault();
      S.closeTab(S.activeTabId);
    }
    // Ctrl+Tab = next ROOT tab (SA4E-454 dot 8.1 Muc 3: master-detail —
    // cycling goes over the bar's root sessions, then into their last child).
    if (e.ctrlKey && e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      var roots = S.rootTabIds ? S.rootTabIds() : S.tabs.map(function(t) { return t.id; });
      if (roots.length === 0) return;
      var idx = roots.indexOf(S.activeTabId);
      if (idx === -1 && S.getTab(S.activeTabId) && S.getTab(S.activeTabId).parentTabId) {
        idx = roots.indexOf(S.getTab(S.activeTabId).parentTabId);
      }
      var nextIdx = (idx + 1) % roots.length;
      var nextRoot = roots[nextIdx];
      S.switchToTab((S.lastViewedByRoot && S.lastViewedByRoot[nextRoot]) || nextRoot);
    }
    // Ctrl+Shift+Tab = prev ROOT tab
    if (e.ctrlKey && e.shiftKey && e.key === "Tab") {
      e.preventDefault();
      var roots2 = S.rootTabIds ? S.rootTabIds() : S.tabs.map(function(t) { return t.id; });
      if (roots2.length === 0) return;
      var idx2 = roots2.indexOf(S.activeTabId);
      if (idx2 === -1 && S.getTab(S.activeTabId) && S.getTab(S.activeTabId).parentTabId) {
        idx2 = roots2.indexOf(S.getTab(S.activeTabId).parentTabId);
      }
      var prevIdx = (idx2 - 1 + roots2.length) % roots2.length;
      var prevRoot = roots2[prevIdx];
      S.switchToTab((S.lastViewedByRoot && S.lastViewedByRoot[prevRoot]) || prevRoot);
    }
  });
})();
