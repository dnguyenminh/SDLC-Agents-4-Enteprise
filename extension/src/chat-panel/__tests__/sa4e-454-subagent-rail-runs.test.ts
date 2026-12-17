// @vitest-environment jsdom
/**
 * SA4E-454 UI Polish — the Left Subagent Rail groups subagents by CHAT TURN
 * (time + prompt), then by Round, then by Subagent. The old rail flattened
 * every turn into "ROUND 1 / ROUND 2" so an old turn mixed with a new one.
 * These tests pin the 2-tier grouping, the per-run open state, the filter,
 * the scope label and the reload persistence.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installChatDom, loadChatModules } from './chat-webview-harness';

type S = Record<string, any>;
const posted: any[] = [];
const atHM = (h: number, m: number): string => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };

/** Spawn ONE subagent tab under `rootId` (a unique id is returned). */
function sub(S: S, rootId: string, over: Record<string, unknown>): string {
  const id = `w-${Math.random().toString(36).slice(2, 8)}`;
  S.createTabFromHost({ payload: { tabId: id, parentTabId: rootId, headless: false, ...over } });
  return id;
}

/** A root tab with the two chat turns (14:44 → 3 subs, 19:05 → 2 subs) spawned. */
function setup(): { S: S; rootId: string; turn1: string[]; turn2: string[] } {
  installChatDom();
  posted.length = 0;
  const S = loadChatModules(posted) as S;
  const rootId: string = S.tabs[0].id;
  S.tabs[0].messages.push({ role: 'user', content: 'phối hợp team review workspace', timestamp: atHM(14, 44) });
  const turn1 = [
    sub(S, rootId, { role: 'dev-agent', title: 'dev-agent → backend/src/index.ts', round: 1 }),
    sub(S, rootId, { role: 'qa-agent', title: 'qa-agent → e2e/src/cast.ts', round: 1 }),
    sub(S, rootId, { role: 'dev-agent', title: 'dev-agent → backend/src/index.ts', round: 2, isVerifier: true }),
  ];
  S.tabs[0].messages.push({ role: 'user', content: 'Lập kế hoạch sửa 30 lỗi trong module này', timestamp: atHM(19, 5) });
  const turn2 = [
    sub(S, rootId, { role: 'dev-agent', title: 'dev-agent → backend/src/index.ts', round: 1 }),
    sub(S, rootId, { role: 'qa-agent', title: 'qa-agent → e2e/src/cast.ts', round: 2, isVerifier: true }),
  ];
  S.renderSubagentRail();
  return { S, rootId, turn1, turn2 };
}

const runs = (S: S): HTMLElement[] => Array.from(document.querySelectorAll('.subagent-run')) as HTMLElement[];
const headOf = (run: HTMLElement): string => (run.querySelector('.subagent-run-head') as HTMLElement).textContent || '';
const bodyOf = (run: HTMLElement): HTMLElement => run.querySelector('.subagent-run-body') as HTMLElement;

describe('Subagent rail — 2 chat turns group into 2 runs (newest first, open)', () => {
  beforeEach(() => { vi.useRealTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('19:05 run on top & open; 14:44 run below & collapsed; rounds not mixed', () => {
    const { S } = setup();
    const r = runs(S);
    expect(r).toHaveLength(2);
    expect(headOf(r[0])).toContain('19:05'); // newest first
    expect(headOf(r[1])).toContain('14:44');
    expect(bodyOf(r[0]).style.display).toBe(''); // newest OPEN
    expect(bodyOf(r[1]).style.display).toBe('none'); // older COLLAPSED (DOM kept)
    expect(bodyOf(r[1]).querySelectorAll('.subagent-item').length).toBe(3); // nodes still present
    // Round 1 of each run is scoped separately (19:05 has 1 doer, 14:44 has 2)
    expect(r[0].querySelectorAll('.subagent-round[data-round="1"] .subagent-item')).toHaveLength(1);
    expect(r[1].querySelectorAll('.subagent-round[data-round="1"] .subagent-item')).toHaveLength(2);
  });

  it('clicking the 14:44 head re-opens it; toggling a Round is per-run', () => {
    const { S } = setup();
    const r = runs(S);
    (r[1].querySelector('.subagent-run-head') as HTMLElement).click(); // open 14:44
    S.renderSubagentRail();
    const r2 = runs(S);
    expect(bodyOf(r2[1]).style.display).toBe('');
    // toggle Round 1 of the 19:05 run (index 0) — the 14:44 Round 1 is untouched
    (r2[0].querySelector('.subagent-round[data-round="1"] .subagent-round-head') as HTMLElement).click();
    S.renderSubagentRail();
    const r3 = runs(S);
    expect(r3[0].querySelector('.subagent-round[data-round="1"] .subagent-round-body')!.getAttribute('style')).toContain('display: none');
    expect(r3[1].querySelector('.subagent-round[data-round="1"] .subagent-round-body')!.getAttribute('style') || '').not.toContain('display: none');
  });

  it('Filter [Failed] hides runs without a failed item and auto-opens the matching run', () => {
    const { S, turn1 } = setup();
    S.getTab(turn1[0]).subagentStatus = 'failed';
    S.railFilter = 'failed';
    S.renderSubagentRail();
    const r = runs(S);
    expect(r).toHaveLength(1); // only the 14:44 run has a failed item
    expect(headOf(r[0])).toContain('14:44');
    expect(bodyOf(r[0]).style.display).toBe(''); // auto-opened (a match exists)
    expect(r[0].querySelectorAll('.subagent-item')).toHaveLength(1); // only the failed one
  });
});

describe('Subagent rail — scope label + legacy tab', () => {
  beforeEach(() => { vi.useRealTimers(); });

  it('scopeLabel renders compact; the scope title keeps the full string', () => {
    const { S, turn2 } = setup();
    const el = document.querySelector(`.subagent-item[data-tab-id="${turn2[0]}"]`) as HTMLElement;
    const scope = el.querySelector('.subagent-scope') as HTMLElement;
    expect(scope.textContent).toBe('backend/src/index.ts'); // readable (→ + #files stripped)
    expect(scope.title).toContain('→'); // the full role → scope string
  });

  it('a legacy tab (no runKey/runTimestamp) renders cleanly without crashing', () => {
    const { S, rootId } = setup();
    const legacyId = 'legacy-tab';
    S.tabs.push({ id: legacyId, name: 'old worker', messages: [], tokenCount: 0, maxTokens: 32000, parentTabId: rootId, role: 'dev-agent', round: 1, subagentStatus: 'done', toolCount: 0 });
    expect(() => S.renderSubagentRail()).not.toThrow();
    expect(document.querySelector(`.subagent-item[data-tab-id="${legacyId}"]`)).not.toBeNull();
  });
});

describe('Subagent rail — run metadata persists across a reload', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('sanitizeTabsForSave + handleTabsUpdated keep runKey/runTimestamp/runPrompt/scopeLabel', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { S, turn2 } = setup();
    S.saveStateToDisk();
    vi.advanceTimersByTime(600);
    const saved = posted.filter((m) => m.type === 'chat:saveState').pop();
    const savedSub = saved.payload.tabs.find((t: any) => t.id === turn2[0]);
    expect(savedSub.runKey).toBe(`${S.tabs[0].id}::2`);
    expect(savedSub.runPrompt).toContain('Lập kế hoạch');
    expect(savedSub.scopeLabel).toBe('backend/src/index.ts');
    expect(savedSub.runTimestamp).toBeTruthy();
    S.handleTabsUpdated({ tabs: saved.payload.tabs, activeTabId: S.tabs[0].id });
    const restored = S.getTab(turn2[0]);
    expect(restored.runKey).toBe(`${S.tabs[0].id}::2`);
    expect(restored.runPrompt).toContain('Lập kế hoạch');
    expect(restored.scopeLabel).toBe('backend/src/index.ts');
  });
});
