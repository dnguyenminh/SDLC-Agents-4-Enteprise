/**
 * Unit tests for Session Isolation, Active Purge & Passive TTL Cleanup.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  SessionEvidenceStore,
  getOrCreateEvidenceStore,
  clearAllEvidenceStores,
  querySessionEvidence,
  buildEvidenceKbMetadata,
  formatEvidenceForKb,
  purgeSessionEvidence,
  cleanupExpiredEvidenceStores,
} from '../session-evidence-store.js';
import { ConversationManager } from '../../../chat-panel/conversation-manager.js';
import { NewCommand } from '../../../chat/slash-commands/handlers/NewCommand.js';
import { appendWorkerFindingsIndex } from '../worker-findings-index.js';

describe('Session Isolation & Lifecycle Purge', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-purge-test-'));
    clearAllEvidenceStores();
  });

  afterEach(() => {
    clearAllEvidenceStores();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it('strictly stamps sessionId on each record and isolates queries', () => {
    const storeA = getOrCreateEvidenceStore('sess-A', tmpDir);
    const storeB = getOrCreateEvidenceStore('sess-B', tmpDir);

    const recA = storeA.addEvidence({
      category: 'compiler_error',
      title: 'Type error A',
      description: 'Detail A',
    });
    const recB = storeB.addEvidence({
      category: 'bug',
      title: 'Bug B',
      description: 'Detail B',
    });

    expect(recA.sessionId).toBe('sess-A');
    expect(recB.sessionId).toBe('sess-B');

    const resultsA = querySessionEvidence('sess-A', undefined, tmpDir);
    expect(resultsA).toHaveLength(1);
    expect(resultsA[0].title).toBe('Type error A');

    const resultsB = querySessionEvidence('sess-B', 'bug', tmpDir);
    expect(resultsB).toHaveLength(1);
    expect(resultsB[0].title).toBe('Bug B');

    const emptyCategory = querySessionEvidence('sess-A', 'bug', tmpDir);
    expect(emptyCategory).toHaveLength(0);
  });

  it('builds normalized KB metadata and format payload', () => {
    const meta = buildEvidenceKbMetadata('sess-123', 'architectural_violation');
    expect(meta).toEqual({
      source: 'chat-session:sess-123',
      tags: 'working-evidence,session:sess-123,category:architectural_violation',
      type: 'WORKING_EVIDENCE',
      scope: 'SESSION',
    });

    const store = new SessionEvidenceStore('sess-123');
    const rec = store.addEvidence({
      category: 'compiler_error',
      title: 'TS1005',
      description: 'Syntax error',
      snippet: 'const x = ;',
    });

    const payload = formatEvidenceForKb(rec);
    expect(payload.title).toBe('[compiler_error] TS1005');
    expect(payload.content).toContain('Snippet:\nconst x = ;');
    expect(payload.metadata.source).toBe('chat-session:sess-123');
    expect(payload.metadata.scope).toBe('SESSION');
  });

  it('active purge removes disk directory, in-memory store and calls KB deletion', async () => {
    const sessionId = 'active-purge-sess';
    const store = getOrCreateEvidenceStore(sessionId, tmpDir);
    store.addEvidence({
      category: 'test_failure',
      title: 'UT failed',
      description: 'Expected true',
    });

    const sessionDir = path.join(tmpDir, '.code-intel', 'sessions', sessionId);
    expect(fs.existsSync(sessionDir)).toBe(true);

    // SA4E-445 v2.6: KB deletion is by the ids in the session's findings index
    // (exact), never by a free-text mem_search that could hit unrelated entries.
    const base = { role: 'dev-agent', scope: 'dev-agent → src', round: 1, verifier: false, chars: 10, createdAt: '2026-01-01T00:00:00Z' };
    appendWorkerFindingsIndex(sessionId, tmpDir, { ...base, kbId: 42 });
    appendWorkerFindingsIndex(sessionId, tmpDir, { ...base, kbId: null, error: 'KB down' });
    const mockBridge = { callTool: vi.fn().mockResolvedValue('ok') };

    await purgeSessionEvidence(sessionId, tmpDir, mockBridge);

    expect(fs.existsSync(sessionDir)).toBe(false);
    // Worker findings: exact id-based deletion (SA4E-445 v2.6).
    expect(mockBridge.callTool).toHaveBeenCalledWith('mem_delete', { id: 42 });
    // B1 Phase 2 (SA4E-449): verified findings are purged via ONE mem_search
    // narrowed by type + the session source prefix — free-text-only searches
    // remain banned (that is what could hit unrelated entries).
    expect(mockBridge.callTool).toHaveBeenCalledWith('mem_search', expect.objectContaining({
      type: 'VERIFIED_FINDING',
      source_prefix: 'verified-findings/active-purge-sess/',
    }));
    expect(mockBridge.callTool).toHaveBeenCalledTimes(2); // 1 exact delete + 1 scoped list (fake returns no ids)

    const freshStore = getOrCreateEvidenceStore(sessionId, tmpDir);
    expect(freshStore.getEvidence()).toHaveLength(0);
  });

  it('passive TTL cleanup deletes expired session dirs and keeps fresh ones', () => {
    const expiredSessionDir = path.join(tmpDir, '.code-intel', 'sessions', 'expired-sess');
    const freshSessionDir = path.join(tmpDir, '.code-intel', 'sessions', 'fresh-sess');
    fs.mkdirSync(expiredSessionDir, { recursive: true });
    fs.mkdirSync(freshSessionDir, { recursive: true });

    const now = Date.now();
    const oldTime = (now - 30 * 60 * 60 * 1000) / 1000; // 30 hours ago in seconds
    fs.utimesSync(expiredSessionDir, oldTime, oldTime);

    const deleted = cleanupExpiredEvidenceStores(tmpDir, 24 * 60 * 60 * 1000);
    expect(deleted).toBe(1);
    expect(fs.existsSync(expiredSessionDir)).toBe(false);
    expect(fs.existsSync(freshSessionDir)).toBe(true);
  });

  it('integrates active purge with ConversationManager closeTab lifecycle', () => {
    const manager = new ConversationManager(5, tmpDir);
    const tab2 = manager.createTab();

    const store = getOrCreateEvidenceStore(tab2.id, tmpDir);
    store.addEvidence({
      category: 'bug',
      title: 'Leak in tab',
      description: 'Tab memory leak',
    });

    const sessionDir = path.join(tmpDir, '.code-intel', 'sessions', tab2.id);
    expect(fs.existsSync(sessionDir)).toBe(true);

    manager.closeTab(tab2.id);

    expect(fs.existsSync(sessionDir)).toBe(false);
    expect(querySessionEvidence(tab2.id, undefined, tmpDir)).toHaveLength(0);
  });

  it('integrates active purge with NewCommand /new slash command lifecycle', async () => {
    const fakeSession = {
      state: { id: 'old-chat-session-id', threadId: 'th-1' },
      get: () => fakeSession.state,
      newSession: () => {
        fakeSession.state = { id: 'new-chat-session-id', threadId: 'th-2' };
        return fakeSession.state;
      },
      restore: (s: any) => { fakeSession.state = s; },
    };
    const fakeChat = { clear: vi.fn() };
    const fakeUi = { confirm: vi.fn().mockResolvedValue(true) };

    const oldSessionDir = path.join(tmpDir, '.code-intel', 'sessions', 'old-chat-session-id');
    fs.mkdirSync(oldSessionDir, { recursive: true });
    expect(fs.existsSync(oldSessionDir)).toBe(true);

    const cmd = new NewCommand(fakeSession as any, fakeChat as any, fakeUi as any, tmpDir);
    const result = await cmd.execute({ command: '/new', rawInput: '/new', args: {}, matchedDescriptor: {} as any });

    expect(result.status).toBe('ok');
    expect(fakeChat.clear).toHaveBeenCalled();
    expect(fs.existsSync(oldSessionDir)).toBe(false);
  });
});
