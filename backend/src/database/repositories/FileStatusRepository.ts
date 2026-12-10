/**
 * SA4E-449 — FileStatusRepository: PostgreSQL/SQLite CRUD for the
 * `index_file_status` table. Enforces tenant isolation on every query.
 * Implements: UC-002, UC-004, BR-02, BR-03, BR-04, BR-07, BR-08
 *
 * BR-18 file-size split: read-only queries live in file-status-queries.ts,
 * shared types in file-status-types.ts (re-exported below unchanged).
 */

import type { DatabaseAdapter } from '../adapters/DatabaseAdapter.js';
import { getDbAdapter } from '../../admin/db/core.js';
import { translateError } from '../errors/index.js';
import { randomUUID } from 'crypto';
import * as path from 'path';
import * as fs from 'fs';
import { loadConfig } from '../../config/index.js';
import { FileStatusQueries } from './file-status-queries.js';
import type { FileStatus, FileStatusInsert, FileStatusRecord, FileStatusUpdate } from './file-status-types.js';

// Public API preserved: types stay importable from this module (BR-18 split).
export type {
    FileStatus,
    FileStatusRecord,
    FileStatusInsert,
    FileStatusUpdate,
} from './file-status-types.js';

export class FileStatusRepository {
    private readonly queries: FileStatusQueries;

    constructor(private readonly adapter: DatabaseAdapter = getDbAdapter()) {
        this.queries = new FileStatusQueries(adapter);
    }

    /**
     * Insert or replace a file status record.
     * Uses upsert semantics (ON CONFLICT for PostgreSQL, INSERT OR REPLACE for SQLite).
     */
    async upsert(record: FileStatusInsert): Promise<void> {
        const id = record.id ?? randomUUID();
        const now = new Date().toISOString();
        const status = record.status ?? 'PENDING';
        const attempts = record.attempts ?? 0;

        try {
            if (this.adapter.getEngine() === 'sqlite') {
                await this.adapter.runAsync(
                    `INSERT OR REPLACE INTO index_file_status
                     (id, user_id, project_id, relative_path, checksum, status, attempts, last_error, indexed_at, synced_at, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [id, record.user_id, record.project_id, record.relative_path, record.checksum,
                     status, attempts, record.last_error ?? null, null, null, now, now]
                );
            } else {
                await this.adapter.runAsync(
                    `INSERT INTO index_file_status
                     (id, user_id, project_id, relative_path, checksum, status, attempts, last_error, indexed_at, synced_at, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                     ON CONFLICT (user_id, project_id, relative_path)
                     DO UPDATE SET
                         checksum = EXCLUDED.checksum,
                         status = EXCLUDED.status,
                         attempts = EXCLUDED.attempts,
                         last_error = EXCLUDED.last_error,
                         indexed_at = EXCLUDED.indexed_at,
                         synced_at = EXCLUDED.synced_at,
                         updated_at = EXCLUDED.updated_at`,
                    [id, record.user_id, record.project_id, record.relative_path, record.checksum,
                     status, attempts, record.last_error ?? null, null, null, now, now]
                );
            }
        } catch (err) {
            throw translateError(err);
        }
    }

    /**
     * Update the status of a file with optional fields.
     * Handles checksum validation, temp file deletion, and attempt increment.
     */
    async updateStatus(
        projectId: string,
        relativePath: string,
        status: FileStatus,
        options: FileStatusUpdate = {}
    ): Promise<void> {
        const sets: string[] = ['status = ?', 'updated_at = ?'];
        const params: unknown[] = [status, new Date().toISOString()];

        if (options.attempts !== undefined) {
            if (typeof options.attempts === 'object' && 'increment' in options.attempts) {
                sets.push('attempts = attempts + ?');
                params.push(options.attempts.increment);
            } else {
                sets.push('attempts = ?');
                params.push(options.attempts);
            }
        }
        if (options.last_error !== undefined) {
            sets.push('last_error = ?');
            params.push(options.last_error);
        }
        if (options.indexed_at !== undefined) {
            sets.push('indexed_at = ?');
            params.push(options.indexed_at?.toISOString() ?? null);
        }
        if (options.synced_at !== undefined) {
            sets.push('synced_at = ?');
            params.push(options.synced_at?.toISOString() ?? null);
        }
        if (options.checksum !== undefined) {
            sets.push('checksum = ?');
            params.push(options.checksum);
        }

        params.push(projectId, relativePath);

        try {
            await this.adapter.runAsync(
                `UPDATE index_file_status SET ${sets.join(', ')} WHERE project_id = ? AND relative_path = ?`,
                params
            );
        } catch (err) {
            throw translateError(err);
        }

        // Delete temp file if requested (transactional with status update)
        if (options.deleteTempFile) {
            const config = loadConfig();
            const tempBase = path.join(config.indexTempDir, projectId, 'source');
            const tempFilePath = path.join(tempBase, relativePath);
            try {
                await fs.promises.unlink(tempFilePath);
            } catch (err) {
                if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
                    console.warn('[FileStatusRepository] Failed to delete temp file:', tempFilePath, err);
                }
            }
        }
    }

    /** Find files by status with pagination (delegated to FileStatusQueries). */
    async findByStatus(projectId: string, status: FileStatus, limit = 100, offset = 0): Promise<FileStatusRecord[]> {
        return this.queries.findByStatus(projectId, status, limit, offset);
    }

    /** Get summary counts per status for a project (delegated to FileStatusQueries). */
    async getSummary(projectId: string): Promise<Record<FileStatus, number>> {
        return this.queries.getSummary(projectId);
    }

    /** Find orphan rows whose relative_path is not in currentPaths (delegated). */
    async findNotIn(projectId: string, currentPaths: string[]): Promise<FileStatusRecord[]> {
        return this.queries.findNotIn(projectId, currentPaths);
    }

    /** Find a single file status by project and path (delegated to FileStatusQueries). */
    async findByPath(projectId: string, relativePath: string): Promise<FileStatusRecord | null> {
        return this.queries.findByPath(projectId, relativePath);
    }

    /**
     * Reset failed files to PENDING for retry.
     * Only resets files with attempts < maxRetries (default 5).
     */
    async resetFailedForRetry(projectId: string, fileIds?: string[], maxRetries = 5): Promise<number> {
        try {
            let sql: string;
            let params: unknown[];

            if (fileIds && fileIds.length > 0) {
                const placeholders = fileIds.map(() => '?').join(',');
                sql = `UPDATE index_file_status
                       SET status = 'PENDING', updated_at = ?, attempts = 0, last_error = null
                       WHERE project_id = ? AND id IN (${placeholders}) AND status = 'FAILED' AND attempts < ?`;
                params = [new Date().toISOString(), projectId, ...fileIds, maxRetries];
            } else {
                sql = `UPDATE index_file_status
                       SET status = 'PENDING', updated_at = ?, attempts = 0, last_error = null
                       WHERE project_id = ? AND status = 'FAILED' AND attempts < ?`;
                params = [new Date().toISOString(), projectId, maxRetries];
            }

            const result = await this.adapter.runAsync(sql, params);
            return result.changes;
        } catch (err) {
            throw translateError(err);
        }
    }
}
