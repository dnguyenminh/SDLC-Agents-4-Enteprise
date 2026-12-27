/**
 * SA4E-445 — webview-backed PeerTabManager.
 * Verifies peer_spawn_tab now produces a real UI tab (chat:createTab message).
 */
import { describe, it, expect } from 'vitest';
import { createWebviewTabManager } from '../webview-tab-manager';

describe('SA4E-445 createWebviewTabManager', () => {
  it('createTab sends chat:createTab with a host-generated tabId', () => {
    const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const mgr = createWebviewTabManager((m) => sent.push(m as never));
    const tab = mgr.createTab({ role: 'dev-agent', title: 'Worker' });
    expect(tab.tabId).toBeTruthy();
    expect(sent).toHaveLength(1);
    expect(sent[0].type).toBe('chat:createTab');
    expect(sent[0].payload.tabId).toBe(tab.tabId);
    expect(sent[0].payload.role).toBe('dev-agent');
  });

  it('closeTab sends chat:closeTab with the same tabId', () => {
    const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const mgr = createWebviewTabManager((m) => sent.push(m as never));
    mgr.closeTab('tab-1');
    expect(sent).toHaveLength(1);
    expect(sent[0].type).toBe('chat:closeTab');
    expect(sent[0].payload.tabId).toBe('tab-1');
  });

  it('headless workers DO create a UI tab (visible in subagent rail)', () => {
    const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const mgr = createWebviewTabManager((m) => sent.push(m as never));
    const tab = mgr.createTab({ role: 'dev-agent', headless: true });
    expect(tab.tabId).toBeTruthy();
    expect(tab.headless).toBe(true);
    expect(sent).toHaveLength(1); // chat:createTab IS sent for headless (appears in rail)
    expect(sent[0].type).toBe('chat:createTab');
    expect(sent[0].payload.headless).toBe(true); // headless flag passed to webview
  });

  it('visible tabs (headless:false) DO create a UI tab', () => {
    const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const mgr = createWebviewTabManager((m) => sent.push(m as never));
    mgr.createTab({ role: 'dev-agent', headless: false });
    expect(sent).toHaveLength(1);
    expect(sent[0].type).toBe('chat:createTab');
    expect(sent[0].payload.headless).toBeUndefined(); // no headless flag for visible
  });

  it('propagates parentTabId in the chat:createTab payload (drives nav links)', () => {
    const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const mgr = createWebviewTabManager((m) => sent.push(m as never));
    const tab = mgr.createTab({ role: 'dev-agent', title: 'Worker', parentTabId: 'parent-1' });
    expect(tab.parentTabId).toBe('parent-1');
    expect(sent[0].payload.parentTabId).toBe('parent-1');
  });
});
