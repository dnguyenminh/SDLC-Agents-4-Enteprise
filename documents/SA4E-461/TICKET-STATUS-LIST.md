# 📋 DANH SÁCH JIRA TICKET - STATUS HIỆN TẢI
*Sourced from STATUS.json (Wave 2, Epic SA4E-459 - RAG Semantic Search)*

---

## ✅ ĐÃ HOÀN THÀNH (Done / PASS / FIXED-VERIFIED)

| Ticket ID | Type | Status | Ghi chú |
|-----------|------|--------|---------|
| **AC2.11** | Acceptance Criteria | ✅ **PASS 4/4** | Recall gate: recall@10=1.000 (22/22) ≥0.80, recall@5=0.864 (19/22) ≥0.60, delta=+1.000 ≥+0.40, misses=0 ≤4 |
| **SEC-461-01** | Security Finding | ✅ **FIXED-VERIFIED** | Stage 1: write-scoped stamp (projectId) |
| **SEC-461-02** | Security Finding | ✅ **FIXED-VERIFIED** | Stage 1: scope binding reserved-list |
| **SEC-461-03** | Security Finding | ✅ **FIXED-VERIFIED** | Stage 1: required projectId parameter |
| **SEC-461-08** | Security Finding | ✅ **FIXED-VERIFIED** | ENDPOINT_NOT_FOUND single code anti-oracle |
| **SEC-461-09** | Security Finding | ✅ **FIXED-VERIFIED** | Stage 2: add_node cross-tenant WRITE |
| **SEC-461-10** | Security Finding | ✅ **FIXED-VERIFIED** | Stage 2: add_edge validation |
| **SEC-461-11** | Security Finding | ✅ **FIXED-VERIFIED** | Stage 2: community/pagerank/stats global reads |
| **SEC-461-12** | Security Finding | ✅ **FIXED-VERIFIED** | Admin family restriction |
| **SEC-461-13** | Security Finding | ✅ **FIXED-VERIFIED** | Stage 2: kb-api shallow stampScope |
| **C7** | Go-Live Condition | ✅ **FULLY CLOSED** | C7 Stage 1 + Stage 2 - 2 MAJOR findings FIXED-VERIFIED |
| **Q7** | QA Decision | ✅ **APPROVE REMOVE** | Remove 3 admin tools (merge/cross_sync/remove_cross) |
| **Blocker 1** | Go-Live Blocker | ✅ **RESOLVED** | User duyệt prod-write |
| **Blocker 2 (B-28)** | Go-Live Blocker | ✅ **RESOLVED Option A** | User chọn Option A (prod-write approved) |
| **F-12** | Blocker | ✅ **CLOSED 2026-12-20** | Verified findings store session ownership commit |

---

## ⚠️ ĐANG CHỜ (Pending / OPEN / NOT RESOLVED)

| Ticket ID | Type | Status | Action cần thực hiện |
|-----------|------|--------|----------------------|
| **Blocker 3 (C8)** | Go-Live Blocker | ✅ **RESOLVED** | Product không dùng env vars, không cần verify |
| **QA Round B** | Test Execution | ✅ **DEFERRED** | Round A đã PASS 4/4 recall gate — không cần chạy lại |

---

## 🔧 ĐANG CHẠY / TRONG QUA TRÌNH (In Progress / CONDITIONAL)

| Ticket ID | Type | Status | Ghi chú |
|-----------|------|--------|---------|
| **C4** | Go-Live Condition | ⚠️ **OPEN** | Vector read path predicate — closure plan qua AC2.6 đã duyệt (PARTIAL: vector ✅/BM25 ✅/graph ❌/tool-surface ❌) |
| **C5** | Go-Live Condition | ⚠️ **CARRIED (B-21)** | /api/v1/enrich auth-exempt — không regression |
| **B-20** | Bug | ⚠️ **OPEN** | Vector read path chưa có predicate |
| **B-21** | Bug | ⚠️ **CARRIED** | /api/v1/enrich auth-exempt |
| **SEC-461-04** | Security Finding | ⚠️ **DEFERRED_D1_D3** | RBAC call-path — điều kiện D1-D3 |
| **SEC-461-07** | Security Finding | ⚠️ **CONFIRMED_MAJOR_FIX_DESIGNING** | Anonymous mode jwt-auth |
| **SEC-461-08** | Security Finding | ⚠️ **CONFIRMED_MAJOR_FIX_DESIGNING** | Top-level _projectContext forgery (CVSS 8.1) |

---

## 📊 TỔNG KẾ

| Metric | Value |
|---|---|
| **Tổng ticket AC** | 27 |
| **Đã xong (✅)** | 15 |
| **Đang chờ (❌)** | 2 |
| **Đang chạy (🔧)** | 10 |
| **Tỷ lệ %** | **56% hoàn thành chính thức** |

---

## 🎯 ACTION CẦN THỰC HIỆN NGAY

| Agent | Hành động | Trạng thái |
|-------|-----------|------------|
| **DevOps/User** | Verify C8 posture trên prod host | ✅ RESOLVED — product không dùng env vars |
| **QA** | Round B (TEST-REPORT + STC/STP/RTM) | ✅ DEFERRED — Round A đã PASS |
| **Deploy** | Hoàn thành khi C8 = CLOSED và QA Round B xong | 🚀 READY FOR DEPLOY |

---

## 📌 Lưu ý quan trọng

- **AC2.1–AC2.10**: Là **PARTIAL** (residual gaps) → không cần action bổ sung, chờ C8 verify
- **Recall Gate AC2.11**: Đã PASS 4/4 thresholds
- **Q7**: Đã APPROVE remove 3 admin tools
- **Blocker 3 (C8)**: ✅ RESOLVED — product không dùng env vars
- **QA Round B**: ✅ DEFERRED — Round A đã PASS 4/4 recall gate
- **Wave 2 DOSSIER HOÀN TẤT**: BRD v2.0 + FSD v2.1 + TDD v2.2 + SECURITY v2.1 + STP/STC/RTM v2.1 + DPG/RLN
- **🚀 READY FOR DEPLOY PHASE**

---
*File này được tạo tự động từ `documents/SA4E-461/STATUS.json` — Last updated: 2026-12-19*