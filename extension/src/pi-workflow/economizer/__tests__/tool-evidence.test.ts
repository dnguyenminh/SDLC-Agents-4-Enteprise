/** SA4E-445 B2: evidence pruning — a tool is dropped only on the EVIDENCE. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ToolEvidenceStore, toolEvidencePath } from '../tool-evidence.js';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'econ-tools-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** A store with fast thresholds so the test stays readable. */
function store(role = 'DEV', evidence = 10, minSessions = 2, sessions = 5): ToolEvidenceStore {
  return ToolEvidenceStore.load({ workspaceRoot: root, role, evidence, minSessions, sessions });
}

/** Runs one session in which `used` was called and `loaded` was available. */
function session(s: ToolEvidenceStore, loaded: string[], used: string[], prompts = 10): void {
  for (let i = 0; i < prompts; i++) s.notePrompt();
  for (const tool of used) s.noteUsage(tool);
  s.endSession(loaded);
}

describe('ToolEvidenceStore', () => {
  it('drops nothing on the first session (the evidence has not accrued)', () => {
    const s = store();
    session(s, ['jira_create', 'drawio_export'], [], 10);
    expect(s.exclusions(['jira_create', 'drawio_export'])).toEqual([]);
  });

  it('drops a tool that stayed unused across enough prompts AND sessions', () => {
    const s = store();
    session(s, ['jira_create'], [], 6);
    session(s, ['jira_create'], [], 6);
    expect(s.exclusions(['jira_create'])).toEqual(['jira_create']);
  });

  it('drops a tool that stayed unused through enough consecutive sessions', () => {
    const s = store('DEV', 1000, 1000, 3);
    for (let i = 0; i < 3; i++) session(s, ['drawio_export'], [], 1);
    expect(s.exclusions(['drawio_export'])).toEqual(['drawio_export']);
  });

  it('NEVER drops a tool that was ever seen in use', () => {
    const s = store();
    session(s, ['jira_create', 'drawio_export'], ['jira_create'], 6);
    session(s, ['jira_create', 'drawio_export'], ['jira_create'], 6);
    expect(s.exclusions(['jira_create'])).toEqual([]);
    expect(s.exclusions(['drawio_export'])).toEqual(['drawio_export']);
  });

  it('NEVER drops a protected tool (work surface, discovery pair, code intel)', () => {
    const s = store();
    for (let i = 0; i < 6; i++) session(s, ['read', 'find_tools', 'code_search'], [], 10);
    expect(s.exclusions(['read', 'find_tools', 'code_search'])).toEqual([]);
  });

  it('scopes the evidence by role — a DEV-only tool is not pruned for BA', () => {
    const dev = store('DEV');
    session(dev, ['jira_create'], [], 6);
    session(dev, ['jira_create'], [], 6);
    expect(dev.exclusions(['jira_create'])).toEqual(['jira_create']);
    const ba = store('BA');
    expect(ba.exclusions(['jira_create'])).toEqual([]);
  });

  it('persists the evidence so the NEXT session starts from what was seen', () => {
    const s = store();
    session(s, ['jira_create'], [], 6);
    session(s, ['jira_create'], [], 6);
    expect(fs.existsSync(toolEvidencePath(root))).toBe(true);
    const restored = store();
    expect(restored.exclusions(['jira_create'])).toEqual(['jira_create']);
  });

  it('resets the prompt streak when the tool is used again', () => {
    const s = store();
    session(s, ['jira_create'], [], 6);
    session(s, ['jira_create'], ['jira_create'], 6);
    session(s, ['jira_create'], [], 6);
    expect(s.exclusions(['jira_create'])).toEqual([]);
  });

  it('keeps the other roles counters when one role persists', () => {
    session(store('DEV'), ['jira_create'], [], 6);
    session(store('DEV'), ['jira_create'], [], 6);
    session(store('BA'), ['drawio_export'], [], 6);
    const dev = store('DEV');
    const ba = store('BA');
    expect(dev.exclusions(['jira_create'])).toEqual(['jira_create']);
    expect(ba.exclusions(['drawio_export'])).toEqual([]);
  });
});
