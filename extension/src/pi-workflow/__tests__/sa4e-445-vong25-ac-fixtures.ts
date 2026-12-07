/**
 * SA4E-445 Vòng 2.5 — the shared fixtures of the SM AC-check (runtime half).
 *
 * The source-text half lives in
 * `documents/SA4E-445/evidence/tier1/ac-check-vong25.cjs` (plain `node`).
 * The runtime half needs the vitest `vscode` alias ⇒ it lives in the suite.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseBatchScope } from '../peer/delegation-scope-batch.js';

/** The repo root (the folder that holds `backend/` and `extension/`). */
export function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'backend', 'src')) && fs.existsSync(path.join(dir, 'extension', 'src'))) return dir;
    dir = path.dirname(dir);
  }
  throw new Error('repo root not found');
}

/** The golden files of the 4-scope benchmark (the files the r2 run never reached). */
export const GOLDEN = [
  'e2e/src/screenplay/interactions/WaitForText.ts',
  'backend/src/modules/pega/expression/ExprOperators.ts',
  'backend/src/modules/pega/semantic/analyzer-declare.ts',
];

/** The files inside every batch scope of the units (the units hold SCOPES). */
export function filesOfUnits(units: string[][]): string[] {
  const out: string[] = [];
  for (const unit of units) {
    for (const scope of unit) {
      const batch = parseBatchScope(scope);
      if (batch) out.push(...batch.files);
      else out.push(scope);
    }
  }
  return out;
}

/** True when a scope (dir / file / batch) COVERS the given workspace-relative file. */
export function scopeCovers(scope: string, file: string): boolean {
  const batch = parseBatchScope(scope);
  if (batch) return batch.files.includes(file);
  if (scope === file) return true;
  return file.startsWith(`${scope}/`);
}
