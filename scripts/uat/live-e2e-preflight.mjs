#!/usr/bin/env node
// SA4E-445 — Real-LLM E2E PREFLIGHT (fail-loud, NO stub / NO mock).
//
//   node scripts/uat/live-e2e-preflight.mjs [--check-vsix]
//
// The 4 conditions (ANY failure ⇒ exit 1, nothing is faked):
//   1. the LLM endpoint is REAL   — GET <baseUrl>/models ⇒ HTTP 200 + the model LOADED;
//   2. the code-intel MCP is REAL — JSON-RPC initialize + tools/list (≥1 tool);
//   3. the KB tools exist         — mem_search / mem_ingest (listed) + mem_get (callable);
//   4. the bundle is the INSTALLED one (only with --check-vsix).
//
// The resolution chain + the probes live in ./live-e2e-config.mjs (shared with
// the runner + the gate).
import { runPreflight } from './live-e2e-probe.mjs';

/** Print the summary table of the preflight. */
function printTable(info) {
  const rows = [
    ['LLM URL', info.llmUrl], ['modelId', info.modelId], ['MCP URL', info.mcpUrl],
    ['toolCount', String(info.toolCount)], ['bundleSha', info.bundleSha ?? '(not built)'],
    ['nCtx', info.nCtx ? String(info.nCtx) : '(unknown)'],
    ['loadedModels', (info.loadedModels ?? []).join(', ') || '(none)'],
    ['memGetId', info.memGetId ? String(info.memGetId) : '(not probed)'],
  ];
  const width = Math.max(...rows.map((r) => r[0].length));
  console.log('=== SA4E-445 LIVE E2E PREFLIGHT ===');
  for (const [key, value] of rows) console.log(`${key.padEnd(width)} : ${value}`);
}

/** The CLI entry (exit 1 on ANY failure). */
export async function main(argv = process.argv.slice(2)) {
  const { failures, info } = await runPreflight({ checkVsix: argv.includes('--check-vsix') });
  printTable(info);
  if (failures.length) {
    for (const failure of failures) console.error(`FAIL: ${failure}`);
    return 1;
  }
  console.log('PREFLIGHT: OK');
  return 0;
}

main().then((code) => process.exit(code)).catch((err) => {
  console.error(`FAIL: preflight crashed — ${err.message}`);
  process.exit(1);
});
