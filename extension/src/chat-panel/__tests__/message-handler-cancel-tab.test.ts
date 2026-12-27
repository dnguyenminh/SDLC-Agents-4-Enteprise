/**
 * SA4E-445 UI — Cancel must target the RIGHT tab. The working bar is shared,
 * so `chat:cancelStream` carries the running tabId and the engine aborts THAT
 * tab (not merely the active one).
 */
import { describe, it, expect, vi } from 'vitest';
import { MessageHandler } from '../message-handler';

function makeHandler() {
  const cancel = vi.fn();
  const engine = { cancel } as any;
  const sent: any[] = [];
  const h = new MessageHandler(() => engine, (m) => sent.push(m), '/ws');
  return { h, cancel, sent };
}

describe('MessageHandler — cancel is tab-scoped', () => {
  it('forwards the tabId from chat:cancelStream to engine.cancel with current_only scope', async () => {
    const { h, cancel } = makeHandler();
    await h.handle({ type: 'chat:cancelStream', tabId: 'tab-7' } as any);
    expect(cancel).toHaveBeenCalledWith('tab-7', 'current_only');
  });

  it('does not call cancelAll(undefined) when no tabId or activeTabId exists (SEC-04)', async () => {
    const { h, cancel } = makeHandler();
    await h.handle({ type: 'chat:cancelStream' } as any);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('emits workingStatus(false) with the same tabId so the right bar clears', async () => {
    const { h, sent } = makeHandler();
    await h.handle({ type: 'chat:cancelStream', tabId: 'tab-9' } as any);
    expect(sent.find((m) => m.type === 'chat:workingStatus')).toMatchObject({ working: false, tabId: 'tab-9' });
  });

  it('pins the streamComplete banner to originTabId so it lands on the cancelled tab', async () => {
    const { h, sent } = makeHandler();
    await h.handle({ type: 'chat:cancelStream', tabId: 'w-old' } as any);
    expect(sent.find((m) => m.type === 'chat:streamComplete')).toMatchObject({ streamId: 'cancelled', originTabId: 'w-old' });
  });

  it('omits originTabId when cancel targets the active tab (no tabId supplied)', async () => {
    const { h, sent } = makeHandler();
    await h.handle({ type: 'chat:cancelStream' } as any);
    expect(sent.find((m) => m.type === 'chat:streamComplete')).not.toHaveProperty('originTabId');
  });
});