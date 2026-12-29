/**
 * SA4E-445 — the fixtures of the Pre-UAT Gate round 3 (the false-PASS hunt
 * of the run `preuat-qwen16k`).
 *
 * They reproduce the REAL shape of the live artifacts: a coordinator session
 * with worker findings in the index, and an assistant turn whose only output
 * is the model's REASONING monologue (0 visible text).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** ONE index row (the shape `worker-findings-index.json` stores). */
export function indexRow(localPath: string) {
  return {
    kbId: 653905, role: 'qa-agent', scope: 'e2e/src/screenplay/interactions',
    round: 1, verifier: false, chars: 900, createdAt: '2026-12-06T02:30:00.000Z',
    workerTabId: 'w-85a30959', localPath, verified: true, verifiedCount: 1, declaredCount: 2,
  };
}

/** A workspace with ONE session that HAS worker findings (the live shape). */
export function workspaceWithFindings(tabId: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-fp3-'));
  const dir = path.join(root, '.code-intel', 'sessions', tabId);
  fs.mkdirSync(dir, { recursive: true });
  const local = path.join(dir, 'finding.md');
  fs.writeFileSync(local, 'the verified finding body', 'utf8');
  fs.writeFileSync(
    path.join(dir, 'worker-findings-index.json'),
    JSON.stringify({ entries: [indexRow(local)] }, null, 2),
    'utf8',
  );
  return root;
}

/** A workspace with ONE session that has NO findings (nothing to deliver). */
export function workspaceWithoutFindings(tabId: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-fp3-empty-'));
  fs.mkdirSync(path.join(root, '.code-intel', 'sessions', tabId), { recursive: true });
  return root;
}

/** A collector with NO visible text and a long reasoning monologue. */
export function reasoningOnly(stopReason: string, thinkingChars = 4001) {
  return {
    chunks: [], toolCalls: [], text: '',
    thinking: 'Let me understand the situation. '.repeat(Math.ceil(thinkingChars / 32)).slice(0, thinkingChars),
    stopReason,
  };
}
