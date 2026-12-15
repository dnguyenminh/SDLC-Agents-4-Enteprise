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
        // Click to switch
        item.addEventListener("click", function(e) {
          if (e.target.classList.contains("tab-close")) return;
          var id = this.getAttribute("data-tab-id");
          S.switchToTab(id);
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

  // SA4E-454 dot 8: quick-view popover of archived tabs (end of the tab bar).
  var tabArchivedBtn = S.tabArchivedBtn || document.getElementById("tab-archived-btn");
  var archivedPopover = null;
  function closeArchivedPopover() {
    if (archivedPopover) { archivedPopover.remove(); archivedPopover = null; }
  }
  function buildArchivedPopover() {
    closeArchivedPopover();
    var archived = [];
    for (var i = 0; i < S.tabs.length; i++) { if (S.tabs[i].archived) archived.push(S.tabs[i]); }
    if (archived.length === 0 || !tabBar) return;
    archivedPopover = document.createElement("div");
    archivedPopover.className = "tab-archived-popover";
    archivedPopover.setAttribute("role", "menu");
    archivedPopover.setAttribute("aria-label", "Archived tabs");
    var title = document.createElement("div");
    title.className = "tab-archived-title";
    title.textContent = "Archived tabs (" + archived.length + ")";
    archivedPopover.appendChild(title);
    for (var a = 0; a < archived.length; a++) {
      (function(t) {
        var item = document.createElement("button");
        item.className = "tab-archived-item";
        item.setAttribute("data-tab-id", t.id);
        item.setAttribute("role", "menuitem");
        item.textContent = t.name + " (" + (t.messages ? t.messages.length : 0) + " msgs)";
        item.addEventListener("click", function(ev) {
          ev.stopPropagation();
          S.openTab(t.id); // restore onto the bar + switch to it
          closeArchivedPopover();
        });
        archivedPopover.appendChild(item);
      })(archived[a]);
    }
    tabBar.appendChild(archivedPopover);
  }
  if (tabArchivedBtn) {
    tabArchivedBtn.addEventListener("click", function(e) {
      e.stopPropagation();
      if (archivedPopover) { closeArchivedPopover(); return; }
      buildArchivedPopover();
    });
    document.addEventListener("click", function() { closeArchivedPopover(); });
    document.addEventListener("keydown", function(e) { if (e.key === "Escape") closeArchivedPopover(); });
  }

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
    // Ctrl+Tab = next tab
    if (e.ctrlKey && e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      var idx = -1;
      for (var i = 0; i < S.tabs.length; i++) { if (S.tabs[i].id === S.activeTabId) { idx = i; break; } }
      var nextIdx = (idx + 1) % S.tabs.length;
      S.switchToTab(S.tabs[nextIdx].id);
    }
    // Ctrl+Shift+Tab = prev tab
    if (e.ctrlKey && e.shiftKey && e.key === "Tab") {
      e.preventDefault();
      var idx2 = -1;
      for (var j = 0; j < S.tabs.length; j++) { if (S.tabs[j].id === S.activeTabId) { idx2 = j; break; } }
      var prevIdx = (idx2 - 1 + S.tabs.length) % S.tabs.length;
      S.switchToTab(S.tabs[prevIdx].id);
    }
  });
})();
