/**
 * SA4E-445 — the LIVE WATCHER of the Real-LLM E2E.
 *
 * WHY: the adapter's `onEvent` sink only carries the chat-level events. The
 * real milestones (worker spawn/finish, the KB ingest, the mem_search
 * compaction, the 400 / 500 / fetch-failed failures, the phase timings) live
 * in the session evidence + the SDK transcripts ⇒ the watcher polls them
 * WHILE the turn runs. It NEVER hides a failure.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { LiveE2eProgressLog } from './live-e2e-progress.js';
import type { Observation } from './live-e2e-watcher-types.js';
import { phaseSpans } from './live-e2e-phases.js';
import { isRunMember, scanRecord, type ScanRecord } from './live-e2e-watcher-scan.js';

/** The watcher of ONE live E2E run. */
export class LiveE2eWatcher {
  private readonly observations: Observation[] = [];
  private readonly logged = new Set<string>();
  private readonly offsets = new Map<string, number>();
  private readonly members = new Set<string>();
  private readonly startedAt = Date.now();
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly workspaceRoot: string, private readonly coordTabId: string, private readonly progress: LiveE2eProgressLog, private readonly promptKey = '') {}

  /** Start polling (the poll interval is short enough to catch every step). */
  start(): void {
    this.timer = setInterval(() => this.poll(), 1500);
    this.timer.unref?.();
  }

  /** Stop polling + flush the phase timings. */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.poll();
    this.logPhases();
  }

  /** The session evidence dir of the coordinator. */
  private get sessionDir(): string {
    return path.join(this.workspaceRoot, '.code-intel', 'sessions', this.coordTabId);
  }

  /** Record ONE observation (deduped by its key). */
  private record(key: string, kind: string, detail: string, at: number, meta?: Record<string, unknown>): void {
    if (this.logged.has(key)) return;
    this.logged.add(key);
    const obs: Observation = { at, kind, detail, ...(meta ? { meta } : {}) };
    this.observations.push(obs);
    this.progress.push(kind, detail, meta);
  }

  /** The files of ONE dir (empty when the dir does not exist yet). */
  private listFiles(dir: string): string[] {
    try {
      return fs.readdirSync(dir).filter((f) => !f.startsWith('.'));
    } catch {
      return [];
    }
  }

  /** The mtime of a file (0 when it does not exist). */
  private mtimeOf(file: string): number {
    try {
      return fs.statSync(file).mtimeMs;
    } catch {
      return 0;
    }
  }

  /** Poll the task briefs (a new brief = a worker was spawned). */
  private pollTasks(): void {
    const dir = path.join(this.sessionDir, 'tasks');
    for (const file of this.listFiles(dir)) {
      this.record(`task:${file}`, 'worker:spawn', `task brief ${file}`, this.mtimeOf(path.join(dir, file)));
    }
  }

  /** Poll the finding reports (a new report = a worker finished). */
  private pollFindings(): void {
    const dir = path.join(this.sessionDir, 'findings');
    for (const file of this.listFiles(dir)) {
      const full = path.join(dir, file);
      const size = fs.existsSync(full) ? fs.statSync(full).size : 0;
      this.record(`finding:${file}`, 'worker:finish', `report ${file} (${size} bytes)`, this.mtimeOf(full));
    }
  }

  /** The rows of the worker-findings index (empty when it is not written yet). */
  private indexEntries(): Array<Record<string, unknown>> {
    try {
      const file = path.join(this.sessionDir, 'worker-findings-index.json');
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(data?.entries) ? data.entries : [];
    } catch {
      return [];
    }
  }

  /** Poll the findings index (a new row = a KB ingest happened). */
  private pollIndex(): void {
    for (const e of this.indexEntries()) {
      const kbId = e?.kbId;
      if (kbId === null || kbId === undefined) continue;
      const localPath = typeof e.localPath === 'string' ? e.localPath : '';
      const meta = {
        kbId, scope: e.scope, round: e.round, verifiedCount: e.verifiedCount,
        localPathExists: !!localPath && fs.existsSync(localPath),
      };
      this.record(`kb:${kbId}`, 'kb:ingest',
        `kbId=${kbId} scope="${e.scope ?? ''}" r${e.round ?? '?'} verifiedCount=${e.verifiedCount ?? 0}`,
        Date.parse(String(e.createdAt ?? '')) || this.startedAt, meta);
    }
  }

  /** Is this transcript a member of THIS run (the needle is in its head)? */
  private isMember(full: string): boolean {
    if (this.members.has(full)) return true;
    let head = '';
    try {
      const size = fs.statSync(full).size;
      const fd = fs.openSync(full, 'r');
      const buf = Buffer.alloc(Math.min(65536, size));
      fs.readSync(fd, buf, 0, buf.length, 0);
      fs.closeSync(fd);
      head = buf.toString('utf8');
    } catch {
      return false;
    }
    const member = isRunMember(head, this.coordTabId, this.promptKey);
    if (member) this.members.add(full);
    return member;
  }

  /** Poll the SDK transcripts (the tool calls + the failures). */
  private pollTranscripts(): void {
    const dir = path.join(this.workspaceRoot, '.code-intel', 'sessions');
    for (const file of this.listFiles(dir)) {
      if (!file.endsWith('.jsonl')) continue;
      const full = path.join(dir, file);
      if (this.mtimeOf(full) < this.startedAt - 60_000) continue;
      const from = this.offsets.get(full) ?? 0;
      const size = fs.statSync(full).size;
      if (size <= from || !this.isMember(full)) continue;
      this.offsets.set(full, this.readNewLines(full, from, size));
    }
  }

  /** Read the NEW lines of ONE transcript + report the milestones. */
  private readNewLines(full: string, from: number, size: number): number {
    const fd = fs.openSync(full, 'r');
    try {
      const buffer = Buffer.alloc(size - from);
      fs.readSync(fd, buffer, 0, buffer.length, from);
      const text = buffer.toString('utf8');
      const offsetBase = text.lastIndexOf('\n') + 1;
      for (const line of text.slice(0, offsetBase).split(/\r?\n/)) {
        if (!line.trim()) continue;
        let rec: ScanRecord;
        try { rec = JSON.parse(line); } catch { continue; }
        this.reportRecord(rec, path.basename(full));
      }
      return from + offsetBase;
    } finally {
      fs.closeSync(fd);
    }
  }

  /** Report the milestones of ONE transcript record. */
  private reportRecord(rec: ScanRecord, file: string): void {
    for (const obs of scanRecord(rec, file)) {
      this.record(`${file}:${obs.kind}:${obs.detail}:${obs.at}`, obs.kind, obs.detail, obs.at, obs.meta);
    }
  }

  /** ONE poll of every source. */
  private poll(): void {
    try {
      this.pollTasks();
      this.pollFindings();
      this.pollIndex();
      this.pollTranscripts();
    } catch {
      /* a watcher must never break the run */
    }
  }

  /** Log the phase timings (the durations between the milestones). */
  private logPhases(): void {
    for (const span of phaseSpans(this.observations, this.startedAt)) {
      this.progress.push('phase', `${span.name}: ${span.sec}s`);
    }
  }
}
