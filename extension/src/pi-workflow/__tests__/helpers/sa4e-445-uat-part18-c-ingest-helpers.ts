/** SA4E-445 Part 18C - Ingest test helpers. */

/** Helper: strip code fences from text. */
export async function stripCodeFences(text: string): Promise<string> {
  return text.replace(/```[\s\S]*?```/g, '');
}

/** Helper: create KB meta object. */
export function createMeta(role: string, scope: string, round = 1, verifier = false): any {
  return {
    sessionId: 'tab-x',
    role,
    scope,
    round,
    verifier,
  };
}

/** Helper: create mock KB object. */
export function createMockKb(): any {
  return {
    callTool: async (name: string, args: any) => 'Knowledge entry created',
    store: new Map(),
  };
}

/** Helper: prepare test KB (sets up KB). */
export function prepareTestKb(kb: any): void {
  const { setWorkerFindingsKb } = require('../peer/worker-findings-kb-port.js');
  setWorkerFindingsKb(kb as any);
}

/** Helper: cleanup test workspace. */
export function cleanupTestWorkspace(ws: string): void {
  const fs = require('node:fs');
  fs.rmSync(ws, { recursive: true, force: true });
}