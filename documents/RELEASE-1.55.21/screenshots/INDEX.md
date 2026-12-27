# Screenshots — SDLC Agents 4 Enterprise v1.55.21 (UG assets)

Captured 2026-11-17 during manual UAT via `ide_current_*` tools in the running
Kiro window (full physical screen 2560x1600). Clean captures for the UG doc:
no terminal content, no right auxiliary bar, no stray toasts.

| # | File | Feature | What it shows |
|---|------|---------|---------------|
| 1 | `ug-15521-01-sdlc-chat-panel.png` | SDLC Chat panel | Panel container "SDLC Chat" active, chat webview rendered |
| 2 | `ug-15521-02-show-status.png` | Show Status (toast) | `SDLC Status` toast with ✅ agents / steering / hooks / templates / code-intel-agents / code-intel-hooks / code-intel-skills / code-intel-root / mcp-config + buttons Show File Versions · Inject Missing · Close |
| 3 | `ug-15521-03-settings-panel.png` | Pipeline Settings | `sdlcAgents.openSettings` webview — LLM Provider LMStudio, Base URL `http://localhost:1234/v1`, Model `prism-ml/Bonsai-8B-gguf`, Test LLM |
| 4 | `ug-15521-04-kb-dashboard.png` | KB Dashboard | Stat cards: KB Entries 4,415 · Code Symbols 41,310 · Graph Nodes 48,473 · Users 8 · Uptime 2h30m + Recent Activity |
| 5 | `ug-15521-05-kb-graph.png` | KB Graph 3D | 48.473 nodes · 8.558 edges + Node Types legend |
| 6 | `ug-15521-06-extensions-view.png` | Extensions view | Filter `@installed sdlc-agents` — SDLC Agents 4 Enterprise entry (publisher dinguyenminh, 509ms activation) |
| 7 | `ug-15521-07-sidebar-tree.png` | Sidebar tree | `SDLC AGENTS 4 ENTERPRISE: SDLC AGENTS` tree — Backend Target `http://127.0.0.1:48721`, Logged in as admin, Knowledge Base (Dashboard/Graph/Tags/Quality/Analytics), MCP Wrapper Server Status: Running Port 9183, Quick Actions |

Commands used (via `ide_current_executeCommand`): panel container
`sdlcChatContainer`, `sdlcAgents.status`, `sdlcAgents.openSettings`,
`sdlcAgents.openKbDashboard`, `sdlcAgents.openKbGraph`,
`workbench.extensions.search` args `['@installed sdlc-agents']`,
`sdlcAgentsTree.focus`.

Note: these shots are UG assets — do not commit unless the UG/release flow asks.
