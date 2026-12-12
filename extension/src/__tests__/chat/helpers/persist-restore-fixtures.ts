/**
 * Shared fixtures for the ChatStateManager persist/restore contract tests
 * (AC10e, SA4E-372).
 *
 * WHY a helper: persist-restore-contract.test.ts went over the repo size
 * budget (≤ 200 lines / ≤ 20-line function bodies) once the size gate began
 * scanning it. The message / memento / state builders are pure data factories,
 * so they move out verbatim — the `vi.mock('vscode')` module graph and
 * `createManager` stay in the test file, where they belong.
 */
import { vi } from 'vitest';

/** Tab id shared by every fixture and by the assertions in the test file. */
export const TAB_ID = 'tab-1';

export function makeToolMessage(i: number) {
  return {
    role: 'tool',
    content: '',
    toolData: { id: 'tc-' + i, name: 'control_pwsh', args: { action: 'start' }, status: 'completed', result: 'r' + i },
  };
}

/** 22 entries: 1 user + 20 tools + 1 assistant — MORE than the engine
 *  mirror's last-20 slice, so a restore-side slice/filter is detectable. */
export function makeFullMessages() {
  const messages: any[] = [{ role: 'user', content: 'hello' }];
  for (let i = 0; i < 20; i++) messages.push(makeToolMessage(i));
  messages.push({
    role: 'assistant',
    content: '## answer',
    nodeId: 'pi:c1',
    thinking: 'line one\nline two',
    thinkingUser: true,
    timestamp: '2026-01-01T00:00:00.000Z',
  });
  return messages;
}

/** Memento mock — update stores a JSON round-trip copy, mirroring the real
 *  serialization-backed workspaceState (mutations after update() are lost). */
export function makeMemento(initial: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(initial));
  return {
    keys: () => [...store.keys()],
    get: vi.fn((key: string) => store.get(key)),
    update: vi.fn((key: string, value: unknown) => {
      // Real vscode Memento.update(key, undefined) DELETES the key —
      // JSON round-trip of undefined would throw, so mirror the delete.
      if (value === undefined) { store.delete(key); return; }
      store.set(key, JSON.parse(JSON.stringify(value)));
    }),
  };
}

/** The persisted state payload shape (one tab + its active-tab id). */
export function makeTabState(messages: any[], tokenCount: number) {
  return {
    tabs: [{ id: TAB_ID, name: 'T1', messages, tokenCount, maxTokens: 128000 }],
    activeTabId: TAB_ID,
  };
}
