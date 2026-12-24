/**
 * SA4E-445 — files PROPOSED in a plan section are not "FALSE worker claims".
 *
 * Live (Antigravity session 01a2a83a, OBPM refactor plan): 11 files to create
 * were labelled "[SYSTEM-CHECK UNVERIFIED — file not found] (FALSE worker
 * claim)". The fabricated table row (a file that should EXIST) must still go.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sanitizeVisibleReport } from '../../session-host/turn-report-sanitize.js';
import { planSectionMask } from '../report-proposal-context.js';

let root = '';
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-plan-'));
  for (const rel of ['src/pages/ConnectorsPage.tsx', 'core/logic/Expression.java', 'core/audit/AuditService.java']) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), 'x\n');
  }
});

const REPORT = [
  '## 2. Kết quả scan',
  '| # | File | LOC |',
  '|---|------|-----|',
  '| 1 | `src/pages/ConnectorsPage.tsx` | 886 |',
  '| 5 | `src/pages/CaseDefinitionPage.tsx` | 315 |',
  'Xem thêm GhostHelper.java để biết chi tiết.',
  '',
  '## 3. Kế hoạch Refactor (CHỈ kế hoạch)',
  '### 🥇 Ưu tiên #1: `ConnectorsPage.tsx`',
  '3. Rút logic business vào service `connectors-api.ts`',
  '```',
  'logic/',
  '├── Expression.java',
  '├── parser/',
  '│   ├── ExpressionParser.java',
  '└── ast/',
  '    └── LiteralNode.java',
  '```',
  '### 🥉 Ưu tiên #3: `AuditService.java`',
  '├── AuditDeltaCalculator.java (pure: computeDeltas)',
  '',
  '## 4. Kết luận',
  'Đã kiểm tra GhostService.java trong module core',
].join('\n');

describe('SA4E-445 plan-section proposals', () => {
  it('does not label the files a plan proposes to create', () => {
    const out = sanitizeVisibleReport(REPORT, root);
    for (const n of ['connectors-api.ts', 'ExpressionParser.java', 'LiteralNode.java', 'AuditDeltaCalculator.java']) {
      expect(out).not.toContain(`file not found: ${n}`);
    }
  });

  it('still removes the fabricated row and labels missing names outside the plan', () => {
    const out = sanitizeVisibleReport(REPORT, root);
    expect(out).toContain('fabricated row citing missing file: src/pages/CaseDefinitionPage.tsx');
    expect(out).toContain('file not found: GhostHelper.java');
    expect(out).toContain('file not found: GhostService.java');
  });

  it('a `#` inside a code fence is not a heading; a sibling heading closes the plan', () => {
    const mask = planSectionMask(['## Plan', '```', '# not a heading', '```', 'a', '## Summary', 'b']);
    expect(mask).toEqual([true, true, true, true, true, false, false]);
  });
});
