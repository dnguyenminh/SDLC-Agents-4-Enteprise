/**
 * SA4E-445 — DurableJobStore: file persistence of the durable job records.
 *
 * Jobs live under `<workspaceRoot>/.pi/jobs/<jobId>.json` (the directory comes
 * from `WORKSPACE_DIRS.jobs` — no scattered `.pi/` literals). EVERY write is
 * atomic: a temp file in the same directory + `rename`, so a crash/reload can
 * never leave a half-written record. Errors are never swallowed: a corrupt
 * file, a failed write, or a duplicate id all throw.
 */
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { WORKSPACE_DIRS, workspacePath } from '../../config/harness-constants.js';
import type { DurableJobRecord } from './models/durable-job.js';

/** A job id is a bare filename token — no separators, no leading dot, no `..`. */
const JOB_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const JSON_SUFFIX = '.json';

/** The file store of the durable job records (one JSON file per job). */
export class DurableJobStore {
  constructor(private readonly workspaceRoot: string) {}

  /** The jobs directory (`<root>/.pi/jobs`). */
  private jobsDir(): string {
    return workspacePath(this.workspaceRoot, WORKSPACE_DIRS.jobs);
  }

  /** The JSON file of one job — the id is validated before it touches the disk. */
  private fileFor(jobId: string): string {
    if (!JOB_ID_PATTERN.test(jobId)) {
      throw new Error(`invalid durable job id '${jobId}' (bare [A-Za-z0-9._-]+ token required)`);
    }
    return path.join(this.jobsDir(), `${jobId}${JSON_SUFFIX}`);
  }

  /** Creates a NEW job record; throws when the id already exists (no silent overwrite). */
  async create<T>(record: DurableJobRecord<T>): Promise<DurableJobRecord<T>> {
    const file = this.fileFor(record.id);
    const exists = await fs.access(file).then(() => true, () => false);
    if (exists) throw new Error(`durable job '${record.id}' already exists`);
    await this.writeAtomic(file, JSON.stringify(record, null, 2));
    return record;
  }

  /** One job, or null when it does not exist; a CORRUPT file throws (never swallowed). */
  async get<T>(jobId: string): Promise<DurableJobRecord<T> | null> {
    try {
      return JSON.parse(await fs.readFile(this.fileFor(jobId), 'utf-8')) as DurableJobRecord<T>;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  /** All jobs, newest id first (a missing directory is an empty list). */
  async list<T>(): Promise<DurableJobRecord<T>[]> {
    let names: string[];
    try {
      names = await fs.readdir(this.jobsDir());
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    const records: DurableJobRecord<T>[] = [];
    for (const name of names.filter((n) => n.endsWith(JSON_SUFFIX)).sort().reverse()) {
      const record = await this.get<T>(name.slice(0, -JSON_SUFFIX.length));
      if (record) records.push(record);
    }
    return records;
  }

  /** The checkpoint write — atomic, same format as create. */
  async save<T>(record: DurableJobRecord<T>): Promise<void> {
    await this.writeAtomic(this.fileFor(record.id), JSON.stringify(record, null, 2));
  }

  /** Deletes a job; true when a file was removed, false when it did not exist. */
  async remove(jobId: string): Promise<boolean> {
    try {
      await fs.unlink(this.fileFor(jobId));
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw err;
    }
  }

  /** Atomic write: temp file in the SAME directory + rename (crash-safe, Windows EPERM/EBUSY retry). */
  private async writeAtomic(file: string, data: string): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(tmp, data, 'utf-8');
      for (let attempt = 0; ; attempt++) {
        try {
          await fs.rename(tmp, file);
          return;
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if (attempt < 4 && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) {
            await new Promise((r) => setTimeout(r, 10 * (attempt + 1)));
            continue;
          }
          throw err;
        }
      }
    } catch (err) {
      // Best-effort temp cleanup — a cleanup failure must NEVER mask the real error.
      await fs.unlink(tmp).catch(() => undefined);
      throw err;
    }
  }
}
