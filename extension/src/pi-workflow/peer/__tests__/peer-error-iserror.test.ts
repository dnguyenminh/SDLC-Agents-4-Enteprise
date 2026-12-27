/**
 * Live bug (2026-12-23, tab a0088b22): `peer_send` to the coordinator's OWN tab
 * returned the PEER_002 envelope as a SUCCESSFUL tool result ~40 times, so the
 * repetitive guard never counted a failure. Error envelopes must surface as
 * `isError: true` tool results (the SDK reads `result.isError`).
 */
import { describe, it, expect } from 'vitest';
import { textResult, envelopeOf } from '../tool-results.js';
import { buildPeerSendTool } from '../tools.js';
import { peerError } from '../errors.js';

type Res = { isError?: boolean; content: Array<{ text: string }> };

describe('peer tool error envelopes are tool errors', () => {
  it('textResult flags an error envelope with isError', () => {
    const r = textResult({ error: { code: 'PEER_002', message: 'x' } }) as Res;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('PEER_002'); // the model still reads the envelope
  });

  it('textResult leaves a success payload unflagged', () => {
    const r = textResult({ peers: [] }) as Res;
    expect(r.isError).toBeUndefined();
  });

  it('envelopeOf output of a thrown bus error is flagged', () => {
    const r = textResult(envelopeOf(peerError('PEER_002', 'same tab'))) as Res;
    expect(r.isError).toBe(true);
  });

  it('peer_send to its own tab (PEER_002 thrown by the bus) is an isError result', async () => {
    const bus = {
      deps: { registry: { resolveTabId: (t: string) => t } },
      send: async () => { throw peerError('PEER_002', 'Cannot send a peer task to the same tab.'); },
    } as never;
    const tool = buildPeerSendTool('SELF', bus);
    const r = await tool.execute('id', { tabId: 'SELF', message: 'self' }) as Res;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('PEER_002');
  });
});
