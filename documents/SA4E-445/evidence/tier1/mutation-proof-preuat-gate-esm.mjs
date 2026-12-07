// SA4E-445 — MUTATION PROOF of the Pre-UAT Gate root causes (ESM).
//
// The production code loaded the provider implementations with a lazy CJS
// `require("./openai-provider")`. That resolves ONLY in the bundled CJS
// output (esbuild) and THROWS under any ESM consumer (the live E2E runs the
// unbundled sources). In `peer-approval.ts` the `require()` sat inside a
// fail-open `try/catch`, so the module-resolution error was SWALLOWED and the
// brief LLM silently became `undefined`.
//
// This script reverts each fix and proves the new regression test FAILS (the
// test discriminates the pre-fix behaviour). The original files are restored
// BYTE-EXACT in a `finally` block.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const EXT = join(REPO, 'extension');

/** The SHA-256 of a file (the byte-exact proof of the restore). */
function sha(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
}

/** Run vitest for one test file; returns the exit code + the output. */
function vitest(relTest) {
  const bin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const r = spawnSync(bin, ['vitest', 'run', '--config', 'vitest.config.ts', relTest], {
    cwd: EXT, encoding: 'utf8', shell: true, timeout: 600000,
  });
  return {
    code: r.status ?? -1,
    out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `ERR:${r.error.message}` : ''}`,
  };
}

/** Apply a mutation, run the test, restore the original (byte-exact). */
function mutate(label, file, pairs, relTest) {
  const abs = join(REPO, file);
  const original = readFileSync(abs, 'utf8');
  const before = sha(abs);
  let mutated = original;
  for (const [from, to] of pairs) {
    const hits = mutated.split(from).length - 1;
    if (hits !== 1) {
      console.log(`SKIP ${label}: anchor found ${hits}x (expected 1): ${from.slice(0, 60)}`);
      writeFileSync(abs, original, 'utf8');
      return false;
    }
    mutated = mutated.replace(from, to);
  }
  writeFileSync(abs, mutated, 'utf8');
  let r;
  try { r = vitest(relTest); } finally { writeFileSync(abs, original, 'utf8'); }
  const failed = r.code !== 0;
  const summary = (r.out.match(/Tests\s+.*/) || [''])[0].trim().replace(/\s+/g, ' ');
  const after = sha(abs);
  console.log(`${failed ? 'PROVEN' : 'NOT-PROVEN'} | ${label} | exit=${r.code} | ${summary} | restored=${before === after}`);
  return failed && before === after;
}

/** The regression suite of the ESM root cause. */
const T = 'src/pi-workflow/__tests__/sa4e-445-uat-preuat-gate-esm-import.test.ts';

// 1 — the provider factory loads the OpenAI-compatible provider lazily (the pre-fix rule).
const m1 = mutate('esm: provider factory uses a lazy require()',
  'extension/src/mcp/providers/index.ts',
  [['import { OpenAIProvider } from "./openai-provider";',
    'const { OpenAIProvider } = require("./openai-provider");']],
  T);

// 2 — the brief LLM is resolved lazily inside the fail-open catch (the pre-fix rule).
const m2 = mutate('esm: peer-approval resolves the provider with a lazy require()',
  'extension/src/pi-workflow/session-host/peer-approval.ts',
  [["import { createProviderByType } from '../../mcp/providers';", ''],
    ['    const provider = createProviderByType(',
      "    const { createProviderByType } = require('../../mcp/providers');\n    const provider = createProviderByType("]],
  T);

const proven = [m1, m2].filter(Boolean).length;
console.log(`\nMUTATION PROOF: ${proven}/2 PROVEN (each mutation makes the new test FAIL; the source is restored byte-exact).`);
process.exit(proven === 2 ? 0 : 1);
