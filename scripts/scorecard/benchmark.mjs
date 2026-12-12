// SA4E-445 — Bộ benchmark 4-scope + trọng số/ngưỡng đóng băng theo kế hoạch mục 1 & 4.
import { clamp01, round1 } from './util.mjs';

export const BENCH = {
  weights: { G1: 25, G2: 25, G3: 20, G4: 15, G5: 15 },
  targets: { G1: 100, G2: 85, G3: 75, G4: 90 },
  g5: { baseline: 170, target: 30 },
  penalties: { I1: 15, I2: 20, I3: 25 },
  scopes: [
    { id: 'interactions', path: 'e2e/src/screenplay/interactions', expect: { type: 'bug', file: 'e2e/src/screenplay/interactions/WaitForText.ts', line: 21 } },
    { id: 'expression', path: 'backend/src/modules/pega/expression', expect: { type: 'bug', file: 'backend/src/modules/pega/expression/ExprOperators.ts', line: 71 } },
    { id: 'semantic', path: 'backend/src/modules/pega/semantic', expect: { type: 'bug', file: 'backend/src/modules/pega/semantic/analyzer-declare.ts', line: 62 } },
    { id: 'tasks', path: 'e2e/src/screenplay/tasks', expect: { type: 'clean' } },
  ],
};

/** d_i khi cần đạt NGƯỠNG dưới (m cao hơn target là tốt). */
export const dHigher = (m, target) => round1(100 * clamp01(Math.max(0, target - m) / target));

/** d_i khi cần đạt NGƯỠNG trên (m thấp hơn target là tốt). */
export const dLower = (m, target, baseline) => round1(100 * clamp01(Math.max(0, m - target) / (baseline - target)));
