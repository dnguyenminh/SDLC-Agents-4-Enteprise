/**
 * SA4E-445 D3 — ONE resolver for every citation (read_code_block + EBV).
 *
 * UAT (2026-11-26): the EBV verifier only tried the exact repo-relative path
 * while `read_code_block` had a monorepo fallback — 4/4 recalled entries were
 * marked `[SYSTEM-CHECK UNVERIFIED]` although the files really exist, and two
 * REAL bugs were dropped from the final report.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import * as path from 'node:path';
import { resolveWorkspaceFile, resolveCitedFile, resetWorkspaceScanCache } from '../../../pi-agent/context-retrieval/workspace-path-resolver.js';
import { verifyFinding } from '../finding-verify.js';

const REPO = path.resolve(__dirname, '../../../../..');

beforeAll(() => resetWorkspaceScanCache());

describe('D3 — shared workspace resolver', () => {
  it('resolves the exact workspace-relative path', () => {
    const r = resolveWorkspaceFile(REPO, 'extension/src/pi-workflow/peer/bus.ts');
    expect(r.kind).toBe('found');
  });

  it('resolves a package-relative path (src/... → extension/src/...)', () => {
    const r = resolveWorkspaceFile(REPO, 'src/pi-workflow/peer/bus.ts');
    expect(r.kind).toBe('found');
    if (r.kind === 'found') expect(r.file.effectivePath).toBe('extension/src/pi-workflow/peer/bus.ts');
  });

  it('resolves a scope-relative suffix (peer/bus.ts → extension/src/pi-workflow/peer/bus.ts)', () => {
    const r = resolveWorkspaceFile(REPO, 'peer/bus.ts');
    expect(r.kind).toBe('found');
    if (r.kind === 'found') expect(r.file.effectivePath.endsWith('peer/bus.ts')).toBe(true);
  });

  it('resolves a bare file name when it is unique', () => {
    const r = resolveWorkspaceFile(REPO, 'ProxyAgentFactory.ts');
    expect(r.kind).toBe('found');
    if (r.kind === 'found') expect(r.file.effectivePath.endsWith('ProxyAgentFactory.ts')).toBe(true);
  });

  it('never resolves a path outside the workspace', () => {
    expect(resolveCitedFile(REPO, '../outside.ts')).toBeNull();
    expect(resolveCitedFile(REPO, 'C:\\Windows\\System32\\drivers\\etc\\hosts')).toBeNull();
  });

  it('rejects everything when the workspace root is unknown', () => {
    expect(resolveWorkspaceFile('', 'extension/src/pi-workflow/peer/bus.ts').kind).toBe('rejected');
  });

  it('keeps a non-existent file unresolved', () => {
    expect(resolveCitedFile(REPO, 'backend/src/agent/negotiation/negotiation-constants.ts')).toBeNull();
  });
});

describe('D3 — the EBV verifier uses the shared resolver', () => {
  it('verifies a citation that is only reachable through the resolver', () => {
    // The UAT case: `peer/bus.ts` was reported as "not found" although the
    // file exists under extension/src/pi-workflow/peer/.
    const v = verifyFinding('The registry lives in `peer/bus.ts` (class PeerBus).', REPO);
    expect(v.checks.length).toBeGreaterThan(0);
    expect(v.checks.every((c) => c.found)).toBe(true);
    expect(v.verified).toBe(true);
  });

  it('verifies a bare file-name citation', () => {
    const v = verifyFinding('`ProxyAgentFactory.ts` creates the proxy agent.', REPO);
    expect(v.checks.every((c) => c.found)).toBe(true);
  });

  it('still rejects a fabricated file citation', () => {
    const v = verifyFinding('see backend/src/agent/negotiation/negotiation-constants.ts:8', REPO);
    expect(v.verified).toBe(false);
    expect(v.checks.some((c) => !c.found)).toBe(true);
  });
});
