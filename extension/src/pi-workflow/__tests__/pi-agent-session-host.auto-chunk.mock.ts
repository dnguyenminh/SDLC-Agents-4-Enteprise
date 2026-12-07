/**
 * SA4E-445 — the `pi-coding-agent` MOCK of the auto-chunk test.
 *
 * (Split out of `pi-agent-session-host.auto-chunk.test.ts` — the repo standard
 * keeps every file inside 200 lines AND every function inside 20 SLOC; the
 * `vi.mock` factory was 30 SLOC.)
 *
 * The state lives HERE (not in the test file) because the mock factory is
 * hoisted above the test file's imports ⇒ it can only close over a module.
 */
import { vi } from 'vitest';

/** The prompts the mocked SDK received. */
export const promptCalls: string[] = [];

/** The scripted events the mocked SDK emits (consumed once per prompt). */
export const scripted: { events: unknown[] } = { events: [] };

/** The listeners the mocked SDK session keeps. */
export const listeners: Array<(e: unknown) => void> = [];

/** Emit an event to EVERY listener (the real SDK broadcasts to all). */
export function sessionEmit(evt: unknown): void {
  for (const l of [...listeners]) l(evt);
}

/** The mocked SDK session (subscribe + prompt). */
function mockSession() {
  return {
    subscribe: (listener: (e: unknown) => void) => {
      listeners.push(listener);
      return () => {
        const i = listeners.indexOf(listener);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
    prompt: async (text: string) => {
      promptCalls.push(text);
      // Consume the script once per prompt so chunked runs emit only on the first chunk.
      for (const evt of scripted.events.splice(0)) sessionEmit(evt);
    },
  };
}

/** The mocked `ModelRuntime.create` result. */
function mockRuntime() {
  return {
    setRuntimeApiKey: vi.fn(),
    registerProvider: vi.fn(),
    getModel: () => ({ id: 'test-model' }),
    getModels: () => [{ id: 'test-model' }],
  };
}

/** The pi-coding-agent mock factory (the mocked SDK surface). */
export function mockFactory() {
  return {
    getAgentDir: () => '/tmp/pi',
    ModelRuntime: { create: async () => mockRuntime() },
    SettingsManager: { create: () => ({}) },
    SessionManager: { create: () => ({ getSessionFile: () => '/tmp/s.jsonl' }) },
    DefaultResourceLoader: class { constructor() {} },
    createAgentSession: vi.fn(async () => ({ session: mockSession() })),
  };
}
