// PHAND-18 marker check on the BUILT bundle (node fs.readFileSync().includes()).
// NEVER use Select-String on the 22 MB single-line bundle (false negatives).
// Usage: node scripts/uat/tier1/marker-check.cjs [repoRoot] [version]
const fs = require('node:fs');
const path = require('node:path');
const { REPO_ROOT } = require('./repo-paths.cjs');
const { scanBundleMarkers, installedBundlePath, repoBundlePath } = require('./marker-check-lib.cjs');

const root = process.argv[2] || REPO_ROOT;
// Version = nguồn sự thật: extension/package.json (tránh hardcode stale).
const version = process.argv[3] || process.env.SA4E445_VERSION
  || JSON.parse(fs.readFileSync(path.join(root, 'extension', 'package.json'), 'utf8')).version;

const markers = [
  // PHAND 18 — JJ4/JJ11/JJ12/JJ28/P2 (lane B2)
  'lockAllTools',
  'CLAIM-CHECK TASK POINTER',
  // PHAND 18 — JJ8/JJ27/Q4/JJ29 (lane F)
  'PREVIOUSLY READ',
  'PRE-FETCHED MODULE CONTEXT',
  // PHAND 18 — JJ15/N4/JJ25/JJ13 (lane G)
  // NOTE: the bundle escapes non-ASCII (esbuild default charset=ascii):
  //   em-dash -> \u2014, Vietnamese -> \u0110 / \xED / \xE1 (UPPERCASE hex).
  // => search the ESCAPED form, not the raw character.
  'Open questions \\u2014 NOT verified:',
  'Key points:',
  'Eliminated:',
  // PHAND 18 — quote-matched / verdict (lanes 0A-a / 0A-b)
  'Quote-matched findings (pending verifier):',
  'Quote-matched Findings',
  'unstructured-fallback',
  // PHAND 18 — Q6/Q7/Q8 (lane D)
  'parent-dir-listing',
  // PHAND 18 — P2 (coverage unknown): the literal in the bundle is
  //   `${size}; missing: ${missing}` with missing='unknown' when totalLines===0
  //   => the DISTINCTIVE literal is 'size unknown'.
  'size unknown',
  // PHAND 18 — chat panel clear-all-history (lane CHAT-PANEL)
  'clearAllChatHistory',
  'chat:clearAllHistory',
  // PHAND 18 — guard / budget messages (regression lanes)
  'REPEATED_READ',
  'TOOL_BUDGET_REACHED',
  'TOOL_BUDGET_REACHED: Tool-call budget for this batch reached.',
];

const repo = scanBundleMarkers(repoBundlePath(root), 'repo', markers);
console.log('');
const inst = scanBundleMarkers(installedBundlePath(version), 'installed', markers);
console.log('');
console.log(`SUMMARY repo=${repo.found}/${repo.total} installed=${inst.found}/${inst.total}`);
process.exit(repo.found === repo.total && inst.found === inst.total ? 0 : 1);
