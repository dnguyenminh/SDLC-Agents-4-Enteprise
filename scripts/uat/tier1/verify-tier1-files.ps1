# SA4E-445 — Tập file Vòng-1/Vòng-2 đã đụng (UNION với file quét theo mtime).
# Mục đích: size gate KHÔNG BAO GIỜ bỏ sót file đã đụng (tránh lệch clock/timezone).
$script:ExplicitTouched = @(
  "src\pi-workflow\__tests__\sa4e-445-uat-part18-c-ingest.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part18-c-recall.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part18-fix-f-findings-ingest.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-bb3-bb4.test.ts",
  "src\pi-workflow\__tests__\helpers\sa4e-445-bb-fixtures.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-kk2.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-kk3.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-kk4.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-kk11.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-replay-kk2-kk11-kk1.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-replay-kk3-kk4.test.ts",
  "src\pi-workflow\peer\citation\report-citation-ledger.ts",
  "src\pi-workflow\peer\citation\report-citation-parse.ts",
  "src\pi-workflow\peer\delegation-next-spec.ts",
  "src\pi-workflow\peer\finding-verify-run.ts",
  "src\pi-workflow\peer\worker-findings-kb-index-entry.ts",
  "src\pi-workflow\peer\worker-findings-kb-ingest.ts",
  "src\pi-workflow\peer\worker-findings-kb-store-entry.ts",
  "src\pi-workflow\peer\worker-synthesis-turn.ts",
  "src\pi-workflow\peer\worker-thinking-cap.ts",
  "src\pi-workflow\pi-workflow-adapter\stream-loop-recovery.ts",
  "src\pi-workflow\pi-workflow-adapter\stream-loop-should-continue.ts",
  "src\pi-workflow\session-host\create-host-surface.ts",
  "src\pi-workflow\session-host\turn-executor-run.ts",
  # --- Vòng 2 (Lane A) ---
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-replay-kk3-dedupe-ledger.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-replay-kk6-skip-synthesis.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-replay-4a-prompt-summary-index.test.ts",
  "src\pi-workflow\peer\delegation-summary.ts",
  "src\pi-workflow\peer\findings-directive.ts",
  "src\pi-workflow\peer\spawn-async-report.ts",
  "src\pi-workflow\peer\verified-findings-block.ts",
  "src\pi-workflow\peer\worker-forced-turn.ts",
  "src\pi-workflow\peer\worker-work-loop-policy.ts",
  "src\pi-workflow\peer\worker-work-loop-run.ts",
  # --- Vòng 2 (Lane B — Scope Split + Single-File Exhaustion) ---
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-replay-scope-split.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-replay-scope-exhaustion.test.ts",
  "src\pi-workflow\peer\delegation-budgeted-rounds.ts",
  "src\pi-workflow\peer\delegation-estimate-files.ts",
  "src\pi-workflow\peer\delegation-estimate-split.ts",
  "src\pi-workflow\peer\delegation-scope-files.ts",
  "src\pi-workflow\peer\delegation-scope-single-file.ts",
  "src\pi-workflow\peer\delegation-scopes-split.ts",
  # --- Vòng 2 (Lane D — Host Guard VERIFIED appendix) ---
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-replay-verified-appendix.test.ts",
  "src\pi-workflow\session-host\coordinator-verified-appendix.ts",
  "src\pi-workflow\session-host\turn-visible-prompt.ts",
  # --- Vòng 2 (Lane E — Bug 2 results envelope) ---
  "src\pi-workflow\__tests__\sa4e-445-uat-part19-replay-bug2-results-envelope.test.ts",
  "src\pi-workflow\peer\delegation-spawn.ts",
  "src\pi-workflow\peer\spawn-parallel.ts",
  "src\pi-workflow\peer\spawn-parallel-join.ts",
  # --- Vòng 2.5 (Lane 2 — Coverage Scope Batch) ---
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-coverage-batch.test.ts",
  "src\pi-workflow\peer\delegation-scope-batch.ts",
  "src\pi-workflow\peer\delegation-scope-units.ts",
  "src\pi-workflow\peer\delegation-estimate-tokens.ts",
  "src\pi-workflow\peer\worker-scope-prefetch.ts",
  "src\pi-workflow\peer\worker-scope-prefetch-list.ts",
  "src\pi-workflow\session-host\tool-feedback-extension.ts",
  "src\pi-workflow\session-host\tool-feedback-scope.ts",
  # --- Vòng 2.5 (Lane 3 — pxVal false-rejection) ---
  "src\pi-workflow\peer\finding-citations.ts",
  "src\pi-workflow\peer\__tests__\finding-citations-example-token.test.ts",
  # --- Vòng 2.5 (Lane 4 — Coordinator / QA polish) ---
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-coordinator-polish.test.ts",
  "src\pi-workflow\peer\coordinator-language.ts",
  "src\pi-workflow\peer\delegation-blocking.ts",
  "src\pi-workflow\peer\delegation-specs.ts",
  "src\pi-workflow\session-host\fallback-coordinator-sections.ts",
  "src\pi-workflow\pi-workflow-adapter\adapter-session-turn-stream.ts",
  "src\pi-workflow\pi-workflow-adapter\adapter-auto-delegate.ts",
  # --- Vòng 2.5 (Lane 5 — mem_search compaction) ---
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-mem-compaction.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-mem-tool-feedback.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-vong25-mem-fixtures.ts",
  "src\pi-workflow\session-host\mem-search-compaction.ts",
  "src\pi-workflow\session-host\mem-search-offload.ts",
  "src\pi-workflow\transcript-compaction\mem-budget-compactor.ts",
  "src\pi-workflow\session-host\models\tool-feedback.ts",
  "src\pi-workflow\session-host\host-loader-extensions.ts",
  "src\pi-workflow\session-host\temp-kb-compaction-store.ts",
  "src\pi-workflow\session-host\session-eviction-apply.ts",
  "src\pi-workflow\session-host\session-eviction-hook.ts",
  "src\pi-workflow\session-host\repetitive-guard-observers.ts",
  # --- Vòng 2.5 (Lane 4/5 — SM AC-check + the 16K leaf budget fix) ---
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-ac-check.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-ac-check-citation.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-ac-check-m5.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-vong25-ac-fixtures.ts",
  "src\pi-workflow\peer\role-guidance-data.ts",
  "src\pi-workflow\peer\role-guidance.ts",
  # --- Vòng 2.5 vá 4 (review độc lập: P0 mem budget + P1 language/scope + P2 citations) ---
  "src\pi-workflow\session-host\mem-search-budget.ts",
  "src\pi-workflow\session-host\mem-search-chat-tokens.ts",
  "src\pi-workflow\session-host\session-eviction-budget.ts",
  "src\pi-workflow\transcript-compaction\mem-budget-model.ts",
  "src\pi-workflow\peer\finding-citations-example.ts",
  "src\pi-workflow\peer\delegation-scopes-plan.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-mem-budget-order.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-scope-format.test.ts",
  # --- Vòng 2.5 vá 4 (GÓI CHỐT CUỐI — 3 bug của phiên live 979fa5f4) ---
  "src\pi-workflow\peer\finding-verify-scan.ts",
  "src\pi-workflow\peer\worker-findings-status-states.ts",
  "src\pi-workflow\session-host\fallback-coordinator-findings.ts",
  "src\pi-workflow\peer\delegation-verifier-spec.ts",
  "src\pi-workflow\peer\models\role-keywords.ts",
  "src\pi-workflow\peer\role-affinity.ts",
  "src\pi-workflow\peer\__tests__\auto-delegate.test.ts",
  "src\pi-workflow\peer\__tests__\auto-delegate-scopes.test.ts",
  "src\pi-workflow\peer\__tests__\auto-delegate-report.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-bug1-citations.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-bug2-verdict.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-bug3-roles.test.ts",
  "src\__tests__\backend-local-tools.fixtures.ts",
  "src\__tests__\backend-local-tools.symlink.test.ts",
  "src\__tests__\backend-local-tools.provider.test.ts",
  "src\__tests__\backend-local-tools.envelopes.test.ts",
  "src\__tests__\backend-local-tools.containment.test.ts",
  # --- Vòng 2.5 vá 4 (BUG ẨN — 4 mục do user review: headroom / scope wiring / verdict / sibling lines) ---
  "src\pi-workflow\session-host\tool-feedback-headroom.ts",
  "src\pi-workflow\peer\finding-verify-verdict.ts",
  "src\pi-workflow\peer\finding-cite-path.ts",
  "src\pi-workflow\peer\finding-verify-run.ts",
  "src\pi-workflow\peer\finding-line-content.ts",
  "src\pi-workflow\peer\delegation-specs.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-fix1-headroom.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-fix2-scope-wiring.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-fix3-verdict-tokens.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-vong25-replay-fix4-sibling-lines.test.ts",
  # --- Gói vá 4 lỗi hạ tầng (phiên live `9b9af7b5`: kbId trùng / mem_get chết / race learnNCtx / false fabricated) ---
  "src\pi-workflow\__tests__\sa4e-445-uat-live9b9af7b5-fix1-kb-source.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-live9b9af7b5-fix2-mem-get-fallback.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-live9b9af7b5-fix3-context-selfheal.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-live9b9af7b5-fix4-verify-anchors.test.ts",
  "src\pi-workflow\peer\worker-findings-local-copy.ts",
  "src\pi-workflow\peer\worker-findings-kb-text.ts",
  "src\pi-workflow\peer\worker-findings-recall-body.ts",
  "src\pi-workflow\peer\worker-findings-recall-entry.ts",
  "src\pi-workflow\peer\worker-findings-verify-keep.ts",
  "src\pi-workflow\peer\source-matcher.ts",
  "src\pi-workflow\peer\session-gateway-executor.ts",
  "src\pi-workflow\peer\session-gateway-state.ts",
  "src\pi-workflow\peer\__tests__\peer-parallel.test.ts",
  "src\pi-workflow\peer\__tests__\peer-parallel.helpers.ts",
  "src\pi-workflow\session-host\create-host-context.ts",
  "src\pi-workflow\pi-workflow-adapter\adapter-session-turn-errors.ts",
  # --- Real-LLM E2E Pre-UAT Gate (Tầng 1.5 wiring + headless live runner) ---
  "src\test\mocks\vscode-config.ts",
  "src\pi-workflow\__tests__\sa4e-445-pipeline-wiring.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-preuat-gate-esm-import.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-preuat-gate-progress-scan.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-preuat-gate-checks.test.ts",
  "src\pi-workflow\__tests__\sa4e-445-uat-preuat-gate-coord.test.ts",
  "src\pi-workflow\__tests__\helpers\sa4e-445-wiring-fixtures.ts",
  "src\pi-workflow\live-e2e\live-e2e-entry.test.ts",
  "src\pi-workflow\live-e2e\live-e2e-manifest.ts",
  "src\pi-workflow\live-e2e\live-e2e-phases.ts",
  "src\pi-workflow\live-e2e\live-e2e-progress.ts",
  "src\pi-workflow\live-e2e\live-e2e-prompt.ts",
  "src\pi-workflow\live-e2e\live-e2e-runtime.ts",
  "src\pi-workflow\live-e2e\live-e2e-server-manager.ts",
  "src\pi-workflow\live-e2e\live-e2e-tab-manager.ts",
  "src\pi-workflow\live-e2e\live-e2e-watcher-types.ts",
  "src\pi-workflow\live-e2e\live-e2e-watcher-scan.ts",
  "src\pi-workflow\live-e2e\live-e2e-watcher.ts",
  # --- root-cause: lazy CJS `require()` của file `.ts` chỉ resolve trong bundle CJS ---
  "src\mcp\providers\index.ts",
  "src\pi-workflow\session-host\peer-approval.ts"
)

# File đã đụng: quét theo mtime (>= cutoff) UNION với tập explicit ở trên.
function Get-TouchedFileList {
  $ext = $script:Ext
  $cutoffDate = Get-Date $script:Cutoff
  $files = Get-ChildItem (Join-Path $ext "src") -Recurse -Filter *.ts -File |
    Where-Object { $_.LastWriteTime -ge $cutoffDate } |
    ForEach-Object { $_.FullName.Substring($ext.Length + 1) }
  foreach ($f in $script:ExplicitTouched) {
    if (Test-Path (Join-Path $ext $f)) { $files += $f }
  }
  # SA4E-445 vòng 4: các script của ĐƯỜNG GATE (`.mjs`) cũng phải qua size gate
  # — lần trước `tier2-live-llm-e2e.mjs` có `finishRun` = 22 SLOC ⇒ LỌT khỏi mọi
  # canonical gate vì danh sách touched chỉ quét `extension/src/**/*.ts`.
  # (Phạm vi = đường Pre-UAT gate: `live-e2e-*.mjs` + `tier2-*.mjs`. Các script
  #  legacy khác của `scripts/uat/` — `llm-stub.mjs`, `uat-drive.mjs` — không
  #  nằm trong đường gate ⇒ không ép chuẩn mới lên chúng ở vòng này.)
  $uat = Join-Path (Split-Path $ext -Parent) "scripts\uat"
  if (Test-Path $uat) {
    $files += Get-ChildItem $uat -Filter *.mjs -File |
      Where-Object { $_.Name -like "live-e2e-*" -or $_.Name -like "tier2-*" } |
      ForEach-Object { "..\scripts\uat\$($_.Name)" }
  }
  return @($files | Sort-Object -Unique)
}
