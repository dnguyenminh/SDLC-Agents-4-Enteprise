# Release Notes — v1.55.17

**Release Date:** 2026-11-08  
**Ticket:** SA4E-394  
**Branch:** main  
**Git Tag:** v1.55.17

---

## 🎯 Summary

This release implements **multi-worktree `base_dir` support** for all 8 MCP tools that accept `file_path` parameters. This enables AI agents operating from different worktrees (e.g., Orca worktrees) to resolve relative file paths against the correct workspace root per invocation, instead of being pinned to a single server-startup root.

**Jira Ticket:** [SA4E-394](https://jiraassist.atlassian.net/browse/SA4E-394) — [MCP Tools] Hỗ trợ multi-worktree: tham số base_dir per-call (hoặc multi-root registry) cho mọi tool nhận file_path

---

## 🚀 Key Features

### 1. Per-Call `base_dir` Parameter (Option A)
All 8 path-accepting MCP tools now accept an optional `base_dir` (alias `workspace_root`) parameter:
- `mem_ingest_file`
- `embed_image`
- `drawio_export_png`
- `drawio_auto_layout`
- `jira_attach_file`
- `confluence_add_attachment`
- `sandbox_run`
- `stream_write_file`

### 2. Allowlist-Based Workspace Resolution
- **Configuration:** `MCP_WORKSPACE_ROOTS` environment variable (semicolon-separated on Windows, colon-separated on POSIX)
- **Config file alternative:** `MCP_WORKSPACE_ROOTS_FILE` pointing to JSON with `workspaceRoots` array
- **Precedence:** env → file → legacy single-root
- **Validation:** Only registered roots can be used as `base_dir` (prevents path traversal)

### 3. Containment & Security (Fail-Closed)
- Path resolution normalizes → validates allowlist → resolves → checks containment (post-resolution)
- Symlink escape guard (runtime realpath check)
- Windows case-folding awareness
- Separator-boundary check (prevents `../` escape inside allowlist)
- Zero side-effect on rejection (no filesystem ops before validation)

### 4. Backward Compatibility (AC3)
- Omitting `base_dir` → legacy pinned root behavior (byte-identical)
- All 71 existing test cases pass (TC-1..TC-71)
- RTM 52/52 = 100% coverage maintained

---

## 🔒 Security Improvements

| Finding | Severity | Status |
|---------|----------|--------|
| SEC-01: Legacy `mem_ingest_file` containment | High | ✅ Fixed (legacy routed through resolver) |
| SEC-02: Sandbox command injection (CWE-78) | Medium | ✅ Fixed (`quoteForShell()` with POSIX/Windows quoting) |
| SEC-03: Output-proxy `base_dir` parity | Medium | ✅ Fixed (forward `base_dir` to re-resolve) |
| SEC-04: zod CVE GHSA-mrhx-c7xc-m3w5 | Medium | ✅ Fixed (zod 3.25.76 → 4.6.6) |

**Penetration Test:** LOW risk — GO for deployment  
**Security Deployment Review:** LOW risk — GO with conditions (3 Medium findings for follow-up)

---

## 🐳 Deployment Changes

### Docker (SDR-01, SDR-02, SDR-03)
- ✅ Non-root user `sa4e` (uid 1001) in production/development/test stages
- ✅ Read-only root filesystem (`read_only: true`) with tmpfs for writable dirs
- ✅ No hardcoded credentials — all via environment variables (`${POSTGRES_USER}`, etc.)
- ✅ Allowlist via `MCP_WORKSPACE_ROOTS` env var / config file

### Environment Variables (Production)
```bash
# Required
MCP_WORKSPACE_ROOTS="/workspace/main;/workspace/wt-1;/workspace/wt-2"  # Windows
MCP_WORKSPACE_ROOTS="/workspace/main:/workspace/wt-1:/workspace/wt-2"  # POSIX

# Or via config file
MCP_WORKSPACE_ROOTS_FILE="/etc/sa4e/workspace-roots.json"
# {"workspaceRoots": ["/workspace/main", "/workspace/wt-1", "/workspace/wt-2"]}

# Database (required for postgres service)
POSTGRES_USER=sa4e
POSTGRES_PASSWORD=<secure-password>
POSTGRES_DB=sa4e

# Workspace paths (must match host paths)
PRIMARY_WORKSPACE=/path/to/main
ORCA_WORKSPACE_1=/path/to/wt-1
```

---

## 📦 Package Versions

| Package | Version |
|---------|---------|
| `sdlc-agents-4-enterprise-monorepo` | 1.55.17 |
| `sdlc-agent-4-enterprise-server` | 1.55.17 |
| `sdlc-agents-4-enterprise` (extension) | 1.55.17 |

---

## 🧪 Testing

| Suite | Result |
|-------|--------|
| Backend unit/integration/contract | 3,593 passed / 19 skipped |
| Extension compile + vitest | 3,403 passed / 6 skipped |
| Contract tests | 180 passed |
| Integration tests | 78 passed / 15 skipped |
| E2E API tests | 180 passed |
| Static gates (secrets, line-count) | PASS |
| Supply-chain audit (Trivy) | PASS |
| Docker build & Trivy scan | PASS |

**UAT:** Manual verification passed (AC1–AC5 all verified)

---

## 📚 Documentation Updated

| Document | Version |
|----------|---------|
| BRD.md | 1.0 |
| FSD.md | 1.1 (6 diagrams) |
| TDD.md | 1.0 (8 diagrams) |
| STP.md | 1.0 (71 test cases) |
| STC.md | 1.0 (71 test cases, RTM 52/52) |
| DPG.md | 1.1 (2 diagrams + DOCX with embedded images) |
| UG.md | 1.0 (9 sections) |
| SECURITY-ASSESSMENT.md | 1.0 |
| PENTEST-REPORT.md | 1.0 |
| SECURITY-DEPLOY-REVIEW.md | 1.0 |

---

## 🔧 Migration Guide

### For Existing Deployments
1. **Set `MCP_WORKSPACE_ROOTS`** environment variable (or config file)
2. **Restart MCP server** — allowlist loads at startup (no hot-reload)
3. **Verify** — call `tools/list`, check `base_dir` in tool schemas
4. **Test** — call `mem_ingest_file` with `base_dir` pointing to a registered worktree

### Breaking Changes
**None** — fully backward compatible (AC3)

### Deprecation
- `workspace_root` parameter alias deprecated (use `base_dir`)
- Legacy single-root mode still supported when `base_dir` omitted

---

## 🐛 Known Issues / Follow-up

| ID | Description | Priority |
|----|-------------|----------|
| PT-01 | Symlink TOCTOU window in `symlinkEscape()` (fail-open on errors) | Medium — follow-up sprint |
| PT-02 | Windows `%VAR%` expansion in `sandbox_run` command building | Medium — follow-up sprint |
| PT-04 | Unicode NFC normalization not applied before containment check | Low — follow-up sprint |
| SDR-05 | TLS for MCP endpoint not enforced | Medium — next release |
| SDR-07 | Rate limiting on tool dispatcher | Medium — next release |

---

## 📦 Artifacts

| Artifact | Location |
|----------|----------|
| Docker Image | `ghcr.io/dnguyenminh/sdlc-agent-4-enterprise-server:1.55.17` |
| Extension VSIX | `sdlc-agents-4-enterprise-1.55.17.vsix` |
| Source Tag | `v1.55.17` |

---

## 🙏 Acknowledgments

**Team:** SM, BA, SA, DEV, QA, DevOps, Security agents  
**Pipeline:** Multi-agent SDLC (Phases 1–7 completed)  
**Autonomy Level:** L3 (Unattended — only UAT gate human-approved)

---

**Git Tag:** `v1.55.17`  
**Commit:** `a9151a22` (merge + TC-308 fix)  
**Pipeline Run:** CI Green ✅ | Docker Build ✅ | UAT Approved ✅ | Penetration Test ✅ | Security Deploy Review ✅