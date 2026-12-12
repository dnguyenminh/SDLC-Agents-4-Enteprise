/**
 * SA4E-445 — getMaxPeerDepth reads the `sdlcAgents.peer.maxDepth` setting.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let configValue: unknown = undefined;

vi.mock('vscode', () => ({
  workspace: {
    getConfiguration: () => ({
      get: (_key: string, def?: unknown) => (configValue !== undefined ? configValue : def),
    }),
  },
}));

import { getMaxPeerDepth, DEFAULT_MAX_PEER_DEPTH } from '../constants.js';

describe('SA4E-445 getMaxPeerDepth (settings)', () => {
  beforeEach(() => { configValue = undefined; });

  it('returns the default when the setting is absent', () => {
    expect(getMaxPeerDepth()).toBe(DEFAULT_MAX_PEER_DEPTH);
  });

  it('reads a configured value', () => {
    configValue = 5;
    expect(getMaxPeerDepth()).toBe(5);
  });

  it('falls back to default for invalid values (0, negative, NaN)', () => {
    configValue = 0;
    expect(getMaxPeerDepth()).toBe(DEFAULT_MAX_PEER_DEPTH);
    configValue = -2;
    expect(getMaxPeerDepth()).toBe(DEFAULT_MAX_PEER_DEPTH);
    configValue = Number.NaN;
    expect(getMaxPeerDepth()).toBe(DEFAULT_MAX_PEER_DEPTH);
  });
});