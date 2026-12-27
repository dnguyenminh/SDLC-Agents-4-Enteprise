/**
 * Session-vs-legacy routing (SA4E-369 UAT root-cause fix).
 * NEW contract: session-first for ALL providers. Keyless LOCAL endpoints
 * (lmstudio/ollama/onnx) take the AgentSession path too — the session host
 * seeds LOCAL_KEYLESS_PLACEHOLDER auth and registers the shared keyless
 * gateway (real /v1/models), which is what makes peer_list/peer_send/
 * peer_status exist in EVERY tab (UG §4). The legacy path remains the
 * fail-safe fallback: any session failure (e.g. the local server lists no
 * models) falls back to legacy, which owns the rich local-endpoint hint.
 * Shared mocks/adapter builder: pi-session-routing.fixture.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createModels } from '@earendil-works/pi-ai';
import type { MutableModels } from '@earendil-works/pi-ai';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import type { PiWorkflowAdapter } from '../pi-workflow-adapter.js';
import {
  mockConfigValues,
  mocks,
  chatErrors,
  makeRoutingAdapter,
  setupRoutingScaffold,
  expectCloudRoutingWiring,
  assertToolProgressAndStreamIdentity,
} from './pi-session-routing.fixture.js';

setupRoutingScaffold();

describe('PiWorkflowAdapter session routing (local vs cloud)', () => {
  let models: MutableModels;
  let onEvent: ReturnType<typeof vi.fn>;
  let adapter: PiWorkflowAdapter | undefined;

  beforeEach(() => {
    models = createModels();
    models.setProvider(fauxProvider().provider);
    onEvent = vi.fn();
  });

  afterEach(() => {
    adapter?.dispose();
    adapter = undefined;
    models.deleteProvider('faux');
  });

  it('lmstudio (keyless local) routes to the SESSION path (peer tools available in every tab)', async () => {
    // SA4E-370: getSetting reads ONLY the new dotted keys post-migration.
    mockConfigValues['llm.provider'] = 'lmstudio';
    mockConfigValues['llm.model'] = '';
    adapter = makeRoutingAdapter(onEvent, models);

    await adapter.invokeChat('hi');

    // SA4E-369 UAT fix: the stale "local → legacy ALWAYS" gate is gone —
    // the session host is created for keyless providers too (this is what
    // registers peer_list/peer_send/peer_status in the tab).
    expect(mocks.ensureSessionHost).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: 'lmstudio' })
    );
    // The turn SUCCEEDS through the mocked session host — no chat errors.
    expect(chatErrors(onEvent)).toEqual([]);
  });

  it('lmstudio session failure falls back to the LEGACY path (fail-safe kept)', async () => {
    // SA4E-370: getSetting reads ONLY the new dotted keys post-migration.
    mockConfigValues['llm.provider'] = 'lmstudio';
    mockConfigValues['llm.model'] = '';
    // Simulate the session host failing to resolve a model (local server
    // unreachable / lists no models → PI_MODEL_UNRESOLVED from createModelRuntime).
    mocks.ensureSessionHost.mockRejectedValueOnce(
      new Error('PI_MODEL_UNRESOLVED: gateway listed no models')
    );
    adapter = makeRoutingAdapter(onEvent, models);

    await adapter.invokeChat('hi');

    // The session was ATTEMPTED (new routing), then the legacy path ran and
    // surfaced ITS OWN error (faux registry has no lmstudio models) — the
    // fail-safe chain is intact: session-first, legacy as the fallback.
    expect(mocks.ensureSessionHost).toHaveBeenCalled();
    const codes = chatErrors(onEvent).map((e) => (e as { code?: string }).code);
    expect(codes).toContain('PI_MODEL_UNRESOLVED');
  });

  it('cloud provider with key routes to the session path', async () => {
    mockConfigValues['llm.provider'] = 'anthropic';
    mockConfigValues['llm.model'] = '';
    adapter = makeRoutingAdapter(onEvent, models, true);

    await adapter.invokeChat('hi');

    expectCloudRoutingWiring(onEvent);
    await assertToolProgressAndStreamIdentity(adapter, onEvent);
  });

  it('closes the stream even for textless turns (tool-only output)', async () => {
    mockConfigValues['llm.provider'] = 'anthropic';
    mockConfigValues['llm.model'] = '';
    adapter = makeRoutingAdapter(onEvent, models, true);
    mocks.promptTurn.mockImplementationOnce(async () => ({
      text: '',
      toolCalls: [],
      sessionFile: '/s.jsonl',
    }));
    const completeSpy = vi.spyOn(adapter.getStreamHandler(), 'emitComplete');
    await adapter.invokeChat('do tools');

    expect(completeSpy).toHaveBeenCalledTimes(1);
    expect(chatErrors(onEvent)).toEqual([]);
  });
});
