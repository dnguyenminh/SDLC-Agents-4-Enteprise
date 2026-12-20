/**
 * SA4E-391 cross-tab routing root-cause regression: the turn origin MUST be
 * pinned from the submitting tab's id (passed into invokeChat), not from the
 * host-local store.activeTab default ('CHAT'). Before the fix, tab A's output
 * rendered in tab B after a mid-turn switch because the stamp used the wrong
 * id space. Shared mocks/adapter builder: pi-session-routing.fixture.ts.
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
} from './pi-session-routing.fixture.js';

setupRoutingScaffold();

describe('PiWorkflowAdapter turn origin pinning (SA4E-391)', () => {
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

  it('pins the turn origin to the submitting tabId (not the store default)', async () => {
    mockConfigValues['llm.provider'] = 'anthropic';
    mockConfigValues['llm.model'] = '';
    adapter = makeRoutingAdapter(onEvent, models, true);

    const tabUuid = 'tab-aaaa-1111';
    // Stamp the StreamHandler origin — this is what every stream event carries
    // and what the webview routes by (getMessageTargetTabId → originTabId).
    const originSpy = vi.spyOn(adapter.getStreamHandler(), 'setOriginTabId');
    await adapter.invokeChat('hi from tab A', undefined, undefined, tabUuid);

    // The session host is keyed by the SUBMITTING tab, not 'CHAT'.
    expect(mocks.ensureSessionHost).toHaveBeenCalledWith(
      expect.objectContaining({ tabId: tabUuid }),
    );
    // Every stream event of this turn is stamped with the submitting tab id.
    expect(originSpy).toHaveBeenCalledWith(tabUuid);
    expect(originSpy).not.toHaveBeenCalledWith('CHAT');
    expect(chatErrors(onEvent)).toEqual([]);
  });
});
