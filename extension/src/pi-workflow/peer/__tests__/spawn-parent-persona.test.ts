/**
 * Group C — ancestry stored by spawn registration (`parentTabId`) and the extracted persona module (design-c §3, §16).
 */
import { describe, expect, it, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers';
import * as personaModule from '../agent-persona.js';
import { executeSpawnParallel, extractPersonaBody, parsePersonaFromContent, resolveAgentPersona } from '../tab-tools.js';
import { buildPeerSpawnTabTool } from '../tools.js';

describe('parentTabId on spawned tabs', () => {
  it('peer_spawn_tab stores the caller as parentTabId', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const res = (await buildPeerSpawnTabTool(TAB_A, h.bus).execute('c', { role: 'dev-agent' })) as { content: Array<{ text: string }> };
    const { tabId } = JSON.parse(res.content[0].text) as { tabId: string };
    expect(h.registry.peekIdentity(tabId)?.parentTabId).toBe(TAB_A);
    expect(h.registry.peekIdentity(tabId)?.spawnedByPeer).toBe(true);
  });

  it('peer_spawn_parallel stores the caller as parentTabId for every worker', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const created: string[] = [];
    const tabManager = { createTab: vi.fn(async (o: { role: string }) => { const tabId = `w-${created.length}`; created.push(tabId); return { tabId, role: o.role }; }), closeTab: vi.fn(), notifyTabCreated: vi.fn() };
    await executeSpawnParallel(TAB_A, h.bus, { workers: [{ role: 'qa-agent', task: 'check' }, { role: 'ta-agent', task: 'check' }] }, tabManager as never);
    expect(created).toHaveLength(2);
    for (const id of created) expect(h.registry.peekIdentity(id)?.parentTabId).toBe(TAB_A);
  });
});

describe('persona extraction keeps tab-tools re-exports intact', () => {
  it('re-exports are the same functions', () => {
    expect(extractPersonaBody).toBe(personaModule.extractPersonaBody);
    expect(parsePersonaFromContent).toBe(personaModule.parsePersonaFromContent);
    expect(resolveAgentPersona).toBe(personaModule.resolveAgentPersona);
  });

  it('parses label and outputDoc and still the legacy fields', () => {
    const p = parsePersonaFromContent('x-agent', '---\nname: x-agent\nlabel: Tester\noutputDoc: STP.md\ncapabilities: [a, B]\nadvertise: "hi"\n---\nbody text');
    expect(p).toMatchObject({ id: 'x-agent', name: 'x-agent', label: 'Tester', outputDoc: 'STP.md', capabilities: ['a', 'b'], advertise: 'hi', personaBody: 'body text' });
  });

  it('falls back when no workspace or no file exists', () => {
    expect(resolveAgentPersona('zz-agent')).toMatchObject({ id: 'zz-agent', capabilities: ['zz'] });
    expect(resolveAgentPersona('zz-agent', '/definitely/not/here')).toMatchObject({ role: 'zz-agent' });
  });
});
