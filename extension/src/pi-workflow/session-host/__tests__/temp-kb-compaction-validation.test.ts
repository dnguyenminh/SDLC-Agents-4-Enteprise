/**
 * Unit tests for:
 * 1. Activity & Sequence diagram generation before execution (`delegation-plan-diagram.ts`, `delegation-summary.ts`)
 * 2. Thinking & Evicted Context Compaction -> Session Temp KB + Key-Points Digest in Active Context
 * 3. Post-Compaction Cross-Validation between Main Context and Temp KB + Session Purge
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import {
  buildActivityDiagram,
  buildSequenceDiagram,
  buildWorkerActivitySequencePlan,
} from '../../peer/delegation-plan-diagram.js';
import { buildPlanSummary } from '../../peer/delegation-summary.js';
import { applySessionContextEviction } from '../session-eviction-hook.js';
import { getOrCreateTempKbStore, clearTempKbStore } from '../temp-kb-compaction-store.js';
import {
  buildTempKbSynthesisContext,
  crossValidateWithTempKb,
} from '../temp-kb-validator.js';
import { purgeSessionEvidence } from '../session-evidence-purge.js';
import { isIntentOnly, stripLeadingIntentChatter } from '../../peer/worker-intent-filter.js';
import { hasRealFindings, nextRoundSpecs } from '../../peer/delegation-rounds.js';
import { WORKER_FINDINGS_VERIFY_DIRECTIVE } from '../../peer/findings-directive.js';
import { resolveContainedPath } from '../../../pi-agent/context-retrieval/path-containment.js';

const tmpDirs: string[] = [];
const sessionIds: string[] = [];

afterEach(async () => {
  for (const sid of sessionIds.splice(0)) clearTempKbStore(sid);
  for (const dir of tmpDirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

describe('1. Activity & Sequence Plan Diagrams before execution', () => {
  const plan = [
    { role: 'security-agent', scope: 'backend/src', task: 'review backend/src' },
    { role: 'qa-agent', scope: 'e2e/src', task: 'review e2e/src' },
  ];

  it('builds valid draw.io XML for both Activity and Sequence diagrams including Temp KB & Cross-Validation', () => {
    const actXml = buildActivityDiagram(plan, 'phối hợp team review workspace');
    expect(actXml).toContain('<mxGraphModel');
    expect(actXml).toContain('Compact Context &amp; Offload to Temp KB');
    expect(actXml).toContain('Cross-Validate with Temp KB &amp; Synthesize findings');

    const seqXml = buildSequenceDiagram(plan, 'phối hợp team review workspace');
    expect(seqXml).toContain('<mxGraphModel');
    expect(seqXml).toContain('Session Temp KB');
    expect(seqXml).toContain('Offload Raw Thinking &amp; Evicted Output');
    expect(seqXml).toContain('Cross-Validate Main Context vs Temp KB');
  });

  it('includes both Activity and Sequence flows in coordinator buildPlanSummary and worker plan', () => {
    const summary = buildPlanSummary(plan, 'review workspace');
    expect(summary).toContain('[AUTO-DELEGATION] PLAN FIRST — activity:');
    expect(summary).toContain('[SEQUENCE — Context Compaction & Temp KB Validation]');
    expect(summary).toContain('Temp KB');

    const workerPlan = buildWorkerActivitySequencePlan('security-agent', 'backend/src', 'review backend/src');
    expect(workerPlan).toContain('[PLAN FIRST — Activity & Sequence Diagram (security-agent → backend/src)]');
    expect(workerPlan).toContain('Activity Flow:');
    expect(workerPlan).toContain('Sequence Flow:');
    expect(workerPlan).toContain('Temp KB');
  });
});

describe('2. Thinking & Evicted Context Compaction -> Temp KB + Key-Points Digest', () => {
  it('offloads raw thinking to Temp KB, retains compact Key-Points Digest in active context, and offloads evicted tool results', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tkb-test-'));
    tmpDirs.push(dir);
    const sid = 'sess-compaction-001';
    sessionIds.push(sid);

    const messages: Message[] = [
      { role: 'user', content: 'Review backend/src for security issues', timestamp: 1 } as Message,
      {
        role: 'assistant',
        content: [
          {
            type: 'thinking',
            thinking:
              'I inspected backend/src/admin/services/rbac.service.ts:29 and confirmed all parameters in createGroup are bound with ? so it is safe. ' +
              'However backend/src/server/routes/admin/context.ts:89 has a missing tenant binding issue in getRequestProjectId. ' +
              'Also backend/src/admin/routes/auth.router.ts was not found (ENOENT) and ruled out.',
          },
          { type: 'text', text: 'Let me read the RBAC service and admin context.' },
          { type: 'toolCall', id: 'tc-evict-1', name: 'grep', arguments: { path: 'backend/src' } },
        ],
        timestamp: 2,
      } as unknown as Message,
      {
        role: 'toolResult',
        toolCallId: 'tc-evict-1',
        toolName: 'grep',
        content: [{ type: 'text', text: `backend/src/admin/db/jwt.ts:64 verified JWT secret fallback. ${'padding '.repeat(400)}` }],
        isError: false,
        timestamp: 3,
      } as unknown as Message,
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Next check' }, { type: 'toolCall', id: 'tc-keep-2', name: 'read_code_block', arguments: {} }],
        timestamp: 4,
      } as unknown as Message,
      {
        role: 'toolResult',
        toolCallId: 'tc-keep-2',
        toolName: 'read_code_block',
        content: [{ type: 'text', text: 'latest active read content' }],
        isError: false,
        timestamp: 5,
      } as unknown as Message,
    ];

    const { messages: compacted, thinkingStrippedCount } = applySessionContextEviction(messages, {
      historyBudgetTokens: 400,
      sessionId: sid,
      workspaceRoot: dir,
    });

    expect(thinkingStrippedCount).toBe(1);
    const asst = compacted[1] as unknown as { content: Array<{ type: string; text?: string }> };
    expect(asst.content.some((b) => b.type === 'thinking')).toBe(false);
    const textBlock = asst.content.find((b) => b.type === 'text')?.text ?? '';
    // SA4E-445 / A9: the Key-Points Digest must NEVER land in the VISIBLE
    // assistant text. The `[THINKING DIGEST → TempKB#...]` marker sat in the
    // answer of the assistant, a 16K model copied the pattern as its answer
    // format and printed 48 fake digests in the next turn. The key points
    // are NOT lost — they live in the Temp KB and in the synthesis context
    // (asserted below); only the copy inside the answer is dropped.
    expect(textBlock).toBe('Let me read the RBAC service and admin context.');
    expect(textBlock).not.toContain('[THINKING DIGEST');

    const store = getOrCreateTempKbStore(sid, dir);
    const entries = store.getEntries();
    expect(entries.some((e) => e.kind === 'thinking')).toBe(true);
    expect(entries.some((e) => e.kind === 'tool_result' && e.toolCallId === 'tc-evict-1')).toBe(true);
    // The key points of the stripped thinking survive in the Temp KB.
    const thinking = entries.find((e) => e.kind === 'thinking')!;
    expect(thinking.digest).toContain('backend/src/admin/services/rbac.service.ts:29');
    expect(thinking.digest).toContain('backend/src/server/routes/admin/context.ts:89');
    expect(thinking.fileLineRefs).toContain('backend/src/server/routes/admin/context.ts:89');

    const mainDraft = 'Found issue in backend/src/server/routes/admin/context.ts:89 regarding X-Project-Id.';
    const validation = crossValidateWithTempKb(sid, mainDraft, dir);
    expect(validation.totalTempKbEntries).toBeGreaterThanOrEqual(2);
    expect(validation.confirmedRefs).toContain('backend/src/server/routes/admin/context.ts:89');
    expect(validation.validationBlock).toContain('[TEMP-KB CROSS-VALIDATION:');

    const synthCtx = buildTempKbSynthesisContext(sid, dir);
    expect(synthCtx).toContain('[TEMP-KB COMPACTED CONTEXT');
    expect(synthCtx).toContain('backend/src/admin/services/rbac.service.ts:29');

    await purgeSessionEvidence(sid, dir);
    expect(getOrCreateTempKbStore(sid, dir).getEntries()).toHaveLength(0);
  });
});

describe('3. Team-Review 5 Systemic Root-Cause Fixes', () => {
  it('RC#1: detects 40+ paragraphs (>3000 chars) of tool-call intent chatter + circuit-breaker banner as isIntentOnly', () => {
    const chatterParas = Array.from(
      { length: 40 },
      (_, i) => `Let me read backend/src/module-${i}/service.ts around lines 10-90 to check how authentication is handled.`,
    );
    chatterParas.push(
      '⚠️ REPETITIVE_EMPTY_SEARCH: 4 consecutive zero-result searches.\n[System: Turn aborted by Circuit Breaker: REPETITIVE_EMPTY_SEARCH]',
    );
    const fullChatter = chatterParas.join('\n\n');
    expect(fullChatter.length).toBeGreaterThan(3000);
    expect(isIntentOnly(fullChatter)).toBe(true);
    expect(hasRealFindings(fullChatter)).toBe(false);
  });

  it('RC#1B: strips 35 leading "Let me..." paragraphs before real findings for Verifier and KB ingestion', () => {
    const chatter = Array.from(
      { length: 35 },
      (_, i) => `Let me check e2e/src/specs/spec-${i}.ts to inspect the selectors and assertions.`,
    ).join('\n\n');
    const findings =
      '1. e2e/src/fixtures/auth.fixture.ts:15 — Hardcoded fallback token — Missing env validation\n' +
      '2. e2e/src/pages/login.page.ts:42 — Race condition on navigation wait — Missing waitForURL';
    const combined = `${chatter}\n\nNow I have reviewed everything. Let me compile the concrete findings:\n\n${findings}`;

    const stripped = stripLeadingIntentChatter(combined);
    expect(stripped).toBe(findings);
    expect(isIntentOnly(combined)).toBe(false);
    expect(hasRealFindings(combined)).toBe(true);

    const next = nextRoundSpecs({
      round: 1,
      specs: [{ role: 'qa-agent', title: 'qa-agent → e2e/src', task: 'review e2e/src' }],
      results: [{ role: 'qa-agent', tabId: 't1', status: 'fulfilled', output: combined, durationMs: 100 }],
    });
    expect(next).toHaveLength(1);
    expect(next[0]!.verifier).toBe(true);
    expect(next[0]!.task).toContain('e2e/src/fixtures/auth.fixture.ts:15');
    expect(next[0]!.task).not.toContain('Let me check e2e/src/specs/spec-0.ts');
  });

  it('RC#4 & RC#5: sanitizes leading dot before Windows drive letter and enforces anti-fabrication directive', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'win-path-'));
    tmpDirs.push(dir);
    const target = path.join(dir, 'sub.ts');
    await fs.writeFile(target, 'export const x = 1;', 'utf8');

    const malformed = `.${target.replace(/\\/g, '/')}`;
    if (process.platform === 'win32') {
      expect(resolveContainedPath(dir, malformed)).toBe(await fs.realpath(target));
    }
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('NO RELEVANT FINDINGS');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('UNVERIFIED / GAP');
  });
});

describe('4. SA4E-445 fix #8 — Role Boundaries preserved through compaction', () => {
  it('agent persona digest extracts hard constraints for sm-agent', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'role-boundaries-test-'));
    tmpDirs.push(dir);

    // Create a mock sm-agent.md with hard constraints
    const agentsDir = path.join(dir, '.code-intel', 'agents');
    await fs.mkdir(agentsDir, { recursive: true });
    const agentFile = path.join(agentsDir, 'sm-agent.md');
    await fs.writeFile(agentFile, `---\nname: sm-agent\nrole: coordination\ncapabilities: [orchestration]\nadvertise: "Coordinates pipeline."\n---\n\nMUST coordinate via KB\nNEVER write code\n⛔ Do not act as other agents\nMANDATORY attach documents to Jira\n`, 'utf8');

    // Import the function that ensures agent persona digest (populates cache)
    const { ensureAgentPersonaDigest } = await import('../../peer/agent-persona-digest.js');
    const { getAgentPersonaDigestSync } = await import('../../peer/agent-persona-digest.js');

    // First, populate the cache by calling ensureAgentPersonaDigest
    await ensureAgentPersonaDigest('sm-agent', dir);

    // Now verify the agent persona digest extracts hard constraints from cache
    const personaDigest = getAgentPersonaDigestSync(dir, 'sm-agent');
    expect(personaDigest).not.toBeNull();
    expect(personaDigest!.hardConstraints).toContain('MUST coordinate via KB');
    expect(personaDigest!.hardConstraints).toContain('NEVER write code');
    expect(personaDigest!.hardConstraints).toContain('⛔ Do not act as other agents');
    expect(personaDigest!.hardConstraints).toContain('MANDATORY attach documents to Jira');
  });

  it('compaction sections model includes roleBoundaries field', async () => {
    const { emptySections } = await import('../../peer/models/compaction-sections.js');
    const sections = emptySections();
    expect(sections).toHaveProperty('roleBoundaries');
    expect(Array.isArray(sections.roleBoundaries)).toBe(true);
    expect(sections.roleBoundaries).toHaveLength(0);
  });
});
