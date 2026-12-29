/**
 * TempKbCompactionStore — Session-scoped temporary KB for context compaction.
 *
 * When context compaction strips historical thinking or evicts low-priority tool
 * results, the raw content + extracted key points are stored here (and optionally
 * mirrored to the backend KB with type WORKER_FINDING) so the main context stays
 * compact while full evidence remains available for post-run cross-validation.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { logger } from '../../logger.js';
import { ingestTempKbEntry } from './temp-kb-kb-mirror.js';
import {
  TempKbFileSchema,
  type TempKbCompactedEntry,
  type TempKbItemKind,
} from './models/temp-kb-compaction.js';

export interface OffloadTempKbInput {
  sessionId: string;
  workspaceRoot?: string;
  sourceKey: string;
  kind: TempKbItemKind;
  turnIndex: number;
  toolCallId?: string;
  toolName?: string;
  filePath?: string;
  rawContent: string;
  digest: string;
  fileLineRefs: string[];
  verifiedFacts: string[];
  deadEnds: string[];
  /**
   * SA4E-445 Vòng 2.5: mirror the entry into the BACKEND KB (default true).
   *
   * The `mem_search` compaction sets it to FALSE: the payload IS the backend
   * KB content — mirroring it back would duplicate every entry and pollute
   * the next search with the previous ones (a feedback loop).
   */
  mirrorToBackendKb?: boolean;
}

/** The OPTIONAL identity fields of one offloaded entry. */
function optionalIdentityOf(input: OffloadTempKbInput): Partial<TempKbCompactedEntry> {
  return {
    ...(input.toolCallId ? { toolCallId: input.toolCallId } : {}),
    ...(input.toolName ? { toolName: input.toolName } : {}),
    ...(input.filePath ? { filePath: input.filePath } : {}),
  };
}

/** The CONTENT fields of one offloaded entry (the full local content). */
function contentOf(input: OffloadTempKbInput): Pick<TempKbCompactedEntry, 'rawContent' | 'digest' | 'fileLineRefs' | 'verifiedFacts' | 'deadEnds'> {
  return {
    // SA4E-445 PHẦN 9: the LOCAL store keeps the FULL content (the KB mirror
    // is the bounded surface — see temp-kb-kb-mirror.ts).
    rawContent: input.rawContent,
    digest: input.digest,
    fileLineRefs: input.fileLineRefs,
    verifiedFacts: input.verifiedFacts,
    deadEnds: input.deadEnds,
  };
}

function storeFilePath(workspaceRoot: string, sessionId: string): string {
  return path.join(workspaceRoot, '.code-intel', 'sessions', sessionId, 'temp-kb-compaction.json');
}

export function hashCompactionKey(prefix: string, content: string): string {
  const digest = crypto.createHash('sha1').update(content, 'utf8').digest('hex').slice(0, 12);
  return `${prefix}:${digest}`;
}

export class TempKbCompactionStore {
  private readonly entries: TempKbCompactedEntry[] = [];
  private readonly seenKeys = new Set<string>();
  private readonly filePath?: string;
  private counter = 0;

  constructor(
    public readonly sessionId: string,
    public readonly workspaceRoot?: string,
  ) {
    if (workspaceRoot && sessionId) {
      this.filePath = storeFilePath(workspaceRoot, sessionId);
      this.loadFromDisk();
    }
  }

  private loadFromDisk(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const parsed = TempKbFileSchema.safeParse(JSON.parse(fs.readFileSync(this.filePath, 'utf8')));
      if (!parsed.success) return;
      for (const entry of parsed.data.entries) {
        this.entries.push(entry);
        this.seenKeys.add(entry.sourceKey);
      }
      this.counter = this.entries.length;
    } catch (err) {
      logger.warn('[TempKbCompactionStore] failed to load disk store', { error: String(err) });
    }
  }

  private saveToDisk(): void {
    if (!this.filePath) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify({ entries: this.entries }, null, 2), 'utf8');
    } catch (err) {
      logger.warn('[TempKbCompactionStore] failed to save disk store', { error: String(err) });
    }
  }

  offload(input: OffloadTempKbInput): TempKbCompactedEntry {
    const existing = this.entries.find((e) => e.sourceKey === input.sourceKey);
    if (existing) return existing;
    this.counter++;
    const entry = this.buildEntry(input);
    this.entries.push(entry);
    this.seenKeys.add(input.sourceKey);
    this.saveToDisk();
    if (input.mirrorToBackendKb !== false) void this.mirrorToBackendKb(entry);
    return entry;
  }

  /** Build the stored entry of one offloaded item. */
  private buildEntry(input: OffloadTempKbInput): TempKbCompactedEntry {
    return {
      id: `tkb-${this.counter}`,
      sessionId: this.sessionId,
      sourceKey: input.sourceKey,
      kind: input.kind,
      turnIndex: input.turnIndex,
      ...optionalIdentityOf(input),
      ...contentOf(input),
      kbId: null,
      timestamp: Date.now(),
    };
  }
  private async mirrorToBackendKb(entry: TempKbCompactedEntry): Promise<void> {
    if (!this.workspaceRoot) return;
    try {
      const kbId = await ingestTempKbEntry(entry);
      if (kbId === undefined) return;
      entry.kbId = kbId;
      this.saveToDisk();
      // SA4E-445 A3: the Temp-KB mirror MUST NOT touch the worker findings
      // index — that file belongs to the peer-worker reports only. The
      // compaction digests were recalled as "compactor (temp-kb:thinking)"
      // rows and polluted the coordinator's [WORKER FINDINGS FROM KB] block.
    } catch { /* fail-open when MCP bridge is offline in unit tests */ }
  }

  getEntries(kind?: TempKbItemKind): readonly TempKbCompactedEntry[] {
    return kind ? this.entries.filter((e) => e.kind === kind) : [...this.entries];
  }

  clear(): void {
    this.entries.length = 0;
    this.seenKeys.clear();
    this.counter = 0;
    this.saveToDisk();
  }
}

const tempStores = new Map<string, TempKbCompactionStore>();

export function getOrCreateTempKbStore(sessionId: string, workspaceRoot?: string): TempKbCompactionStore {
  const existing = tempStores.get(sessionId);
  if (existing) return existing;
  const store = new TempKbCompactionStore(sessionId, workspaceRoot);
  tempStores.set(sessionId, store);
  return store;
}

export function clearTempKbStore(sessionId: string): void {
  const store = tempStores.get(sessionId);
  store?.clear();
  tempStores.delete(sessionId);
}
