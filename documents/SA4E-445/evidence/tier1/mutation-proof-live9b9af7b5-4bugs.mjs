// SA4E-445 live `9b9af7b5` — MUTATION PROOF: revert each production fix of
// the 4 infrastructure bugs and prove the new replay test FAILS (the test
// discriminates the pre-fix behaviour). The original file is restored BYTE-EXACT
// in a `finally` block.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const EXT = join(REPO, 'extension');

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
  let mutated = original;
  for (const [from, to] of pairs) {
    const hits = mutated.split(from).length - 1;
    if (hits !== 1) {
      console.log(`SKIP ${label}: anchor found ${hits}x (expected 1): ${from.slice(0, 60)}`);
      writeFileSync(abs, original, 'utf8');
      return;
    }
    mutated = mutated.replace(from, to);
  }
  writeFileSync(abs, mutated, 'utf8');
  let r;
  try { r = vitest(relTest); } finally { writeFileSync(abs, original, 'utf8'); }
  const failed = r.code !== 0;
  const summary = (r.out.match(/Tests\s+.*/) || [''])[0].trim().replace(/\s+/g, ' ');
  console.log(`${failed ? 'PROVEN' : 'NOT-PROVEN'} | ${label} | exit=${r.code} | ${summary}`);
}

/** The four new replay suites. */
const T1 = 'src/pi-workflow/__tests__/sa4e-445-uat-live9b9af7b5-fix1-kb-source.test.ts';
const T2 = 'src/pi-workflow/__tests__/sa4e-445-uat-live9b9af7b5-fix2-mem-get-fallback.test.ts';
const T3 = 'src/pi-workflow/__tests__/sa4e-445-uat-live9b9af7b5-fix3-context-selfheal.test.ts';
const T4 = 'src/pi-workflow/__tests__/sa4e-445-uat-live9b9af7b5-fix4-verify-anchors.test.ts';

// 1 — the KB source has NO scope suffix (the pre-fix rule: one source per slug).
mutate('bug1 no scope suffix',
  'extension/src/pi-workflow/peer/worker-findings-kb-store-entry.ts',
  [[`function scopeSuffix(rawScope: string, meta: WorkerFindingMeta, discriminator: string): string {
  const parts: string[] = [];
  if (scopeNeedsHash(rawScope)) parts.push(scopeHash(rawScope));
  if (meta.workerTabId && discriminator) parts.push(discriminator);
  return parts.length > 0 ? \`-\${parts.join('-')}\` : '';
}`,
    `function scopeSuffix(rawScope: string, meta: WorkerFindingMeta, discriminator: string): string {
  void rawScope; void meta; void discriminator;
  return '';
}`]], T1);

// 2 — mem_get is NOT protected (a throw kills the recall).
mutate('bug2 no mem_get fallback',
  'extension/src/pi-workflow/peer/worker-findings-recall-body.ts',
  [[`  try {
    const raw = await kb.callTool('mem_get', { id: kbId });
    const outcome = parseKbBody(raw, e);
    if (!outcome.ok) return localOutcome(kb, bKey, e, 'mem_get returned no usable text');
    setCachedBody(kb, bKey, outcome.body);
    return outcome;
  } catch (err) {
    debugError(\`[WorkerFindingsRecall] mem_get #\${kbId} failed — falling back to the local copy\`,
      err instanceof Error ? err : new Error(String(err)));
    return localOutcome(kb, bKey, e, 'mem_get failed');
  }`,
    `  const raw = await kb.callTool('mem_get', { id: kbId });
  const outcome = parseKbBody(raw, e);
  if (!outcome.ok) return outcome;
  setCachedBody(kb, bKey, outcome.body);
  return outcome;`]], T2);

// 3a — the self-heal only fires for a NEWLY learned window (the pre-fix race).
mutate('bug3a isNew-only self-heal',
  'extension/src/pi-workflow/peer/session-gateway-executor.ts',
  [[`    const { learned, isNew } = learnNewNCtx(this.req, raw);
    const canHeal = learned !== undefined
      && !this.selfHealed
      && (isNew || this.builtNCtx === undefined || learned < this.builtNCtx);
    if (!canHeal) throw err;`,
    `    const { learned, isNew } = learnNewNCtx(this.req, raw);
    if (!isNew || learned === undefined) throw err;`]], T3);

// 3b — the leaf decision looks at the window only (the pre-fix condition).
mutate('bug3b window-only leaf prompt',
  'extension/src/pi-workflow/session-host/create-host-context.ts',
  [[`  const leafWorkerPrompt = opts.isPeerWorker === true
    && (opts.readOnly === true || (detectedNCtx ?? LEAF_WORKER_MAX_NCTX) <= LEAF_WORKER_MAX_NCTX);`,
    `  const leafWorkerPrompt = opts.isPeerWorker === true && (detectedNCtx ?? LEAF_WORKER_MAX_NCTX) <= LEAF_WORKER_MAX_NCTX;`]], T3);

// 3c — the user tab does NOT feed the learned window to the gateway.
mutate('bug3c no learnNCtx feed',
  'extension/src/pi-workflow/pi-workflow-adapter/adapter-session-turn-errors.ts',
  [[`  const provider = getProviderContext();
  const learned = learnNCtx(provider?.providerId, provider?.configuredModelId, errMessage);`,
    `  const provider = getProviderContext();
  void provider;
  const learned: number | undefined = undefined;`]], T3);

// 4a — the anchors read the inline backticks only (the pre-fix rule).
mutate('bug4a inline anchors only',
  'extension/src/pi-workflow/peer/source-matcher.ts',
  [[`    if (isExampleSpan(text, m.index ?? 0)) continue;
`, ``],
    [`  for (const anchor of fencedAnchors(text)) out.add(anchor);
`, ``]], T4);

// 4b — the index row takes the verdict verbatim (the pre-fix rule).
mutate('bug4b applyVerifyFields verbatim',
  'extension/src/pi-workflow/peer/worker-findings-kb-index-entry.ts',
  [[`  const keep = keepVerified(entry.verifiedCount ?? 0, verify, entry.error);
  entry.verified = keep ? true : (verify?.verified ?? false);
  entry.systemCheck = verify
    ? (entry.verified ? undefined : formatCheck(verify))
    : '[SYSTEM-CHECK PENDING — no verifier ran]';`,
    `  entry.verified = verify?.verified ?? false;
  entry.systemCheck = verify
    ? (verify.verified ? undefined : formatCheck(verify))
    : '[SYSTEM-CHECK PENDING — no verifier ran]';`]], T4);
