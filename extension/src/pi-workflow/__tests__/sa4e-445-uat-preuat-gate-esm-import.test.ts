/**
 * SA4E-445 — the Pre-UAT Gate: the provider factory MUST resolve under ESM.
 *
 * WHY this test exists: the production factory used to load the provider
 * implementations with a lazy CJS `require("./openai-provider")`. That
 * resolves ONLY in the bundled CJS output (esbuild) and THROWS under any ESM
 * consumer (the live E2E runs the unbundled sources) ⇒ the provider was never
 * built and the run could not start.
 *
 * The second root cause lived in `peer-approval.ts`: the `require()` was
 * wrapped in a fail-open `try/catch`, so the module-resolution error was
 * SWALLOWED ⇒ the brief LLM silently became `undefined` (no persona
 * compression, no LLM task brief) — a silent degradation, never a visible
 * failure.
 *
 * MUTATION PROOF: revert the factory to the lazy `require()` (or remove the
 * static import of `peer-approval.ts`) ⇒ test 1 and test 4 FAIL.
 */
import { describe, expect, it } from 'vitest';
import { createProviderByType } from '../../mcp/providers/index.js';
import { resolveBriefLlm } from '../session-host/peer-approval.js';

describe('SA4E-445 — Pre-UAT Gate: the provider factory resolves under ESM', () => {
  it('builds the LM Studio provider (a lazy require of a .ts file would THROW here)', () => {
    const provider = createProviderByType(
      'lmstudio', undefined, 'my-model', undefined, undefined, 'http://127.0.0.1:1234/v1',
    );
    expect(provider).toBeTruthy();
    expect(typeof provider.chat).toBe('function');
    expect(typeof provider.chatStream).toBe('function');
  });

  it('builds the Ollama provider (the other native family)', () => {
    const provider = createProviderByType('ollama', undefined, 'my-model', 'http://127.0.0.1:11434');
    expect(provider).toBeTruthy();
    expect(typeof provider.chat).toBe('function');
  });

  it('throws (loudly) for an unknown provider without a base URL', () => {
    expect(() => createProviderByType('no-such-provider')).toThrow(/Unknown LLM provider type/);
  });

  it('resolves the brief LLM of a peer worker (the fail-open catch must NOT swallow the import)', () => {
    const brief = resolveBriefLlm({
      workspaceRoot: '.', providerId: 'lmstudio',
      baseUrl: 'http://127.0.0.1:1234/v1', configuredModelId: 'my-model',
    });
    expect(brief).toBeTruthy();
    expect(typeof (brief as { chat?: unknown }).chat).toBe('function');
  });
});
