#!/usr/bin/env node
// SA4E-445 — UAT scorecard tự động (Vòng 0).
// Tính G1..G5, I1..I3, d1..d5, H(s), ΔH và khuyến nghị theo đúng công thức
// trong documents/SA4E-445/TARGET-AND-HEURISTIC-PLAN.md (mục 1, 2, 3).
//
//   node scripts/uat-scorecard.mjs <coordTabId> [--prev <scorecard.json>]
//        [--tag <name>] [--out <file>] [--gates <gates.json>]
//        [--coord-file <transcript.jsonl>] [--repo-root <dir>] [--quiet]
//
// `--coord-file` GHIM transcript coordinator (theo tên file) ⇒ scorecard đo
// ĐÚNG transcript đã chỉ định (dùng bởi gate qua `scorecardArgs`); tên file
// không tồn tại ⇒ fail-loud (không ghi scorecard).
//
// Đầu vào: .pi/sessions/<coordTabId>/ (worker-findings-index.json, findings/,
// tasks/, delivered-report.json) + .pi/sessions/*.jsonl (transcript thật của
// coordinator & worker).
//
// FAIL-LOUD: không xác định được transcript coordinator ⇒ stderr `ERROR: …`,
// exit ≠ 0 và KHÔNG ghi file scorecard (không được sinh scorecard "đẹp" rỗng).
//
// Mô đun hoá: mọi logic nằm trong scripts/scorecard/*.mjs — mỗi file ≤ 200 dòng,
// mỗi hàm ≤ 20 dòng logical SLOC (chuẩn repo AGENTS.md). Import resolve bằng
// import.meta.url ⇒ chạy được từ MỌI cwd.
import { main } from './scorecard/cli.mjs';

main().catch((err) => { console.error(`ERROR: ${err.message}`); process.exit(1); });
