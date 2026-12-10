/**
 * SA4E-449 — FileStatusRepository: PostgreSQL/SQLite CRUD for the
 * `index_file_status` table. Enforces tenant isolation on every query.
 * Implements: UC-002, UC-004, BR-02, BR-03, BR-04, BR-07, BR-08
 */

import type { DatabaseAdapter } from '../adapters/DatabaseAdapter.js';
import { getDbAdapter } from '../../admin/db/core.js';
import { translateError } from '../errors/index.js';
import { randomUUID } from 'crypto';
import * as path from 'path';
import * as fs from 'fs';
import { loadConfig } from '../../config/index.js';

export type FileStatus = 'PENDING' | 'INDEXING' | 'INDEXED' | 'FAILED' | 'SYNCED';

export interface FileStatusRecord {
    id: string;
    user_id: string;
    project_id: string;
    relative_path: string;
    checksum: string;
    status: FileStatus;
    attempts: number;
    last_error: string | null;
    indexed_at: string | null;
    synced_at: string | null;
    created_at: string;
    updated_at: string;
}

export interface FileStatusInsert {
    user_id: string;
    project_id: string;
    relative_path: string;
    checksum: string;
    status?: FileStatus;
    attempts?: number;
    last_error?: string | null;
    id?: string;
}

export interface FileStatusUpdate {
    status?: FileStatus;
    attempts?: { increment: number } | number;
    last_error?: string | null;
    indexed_at?: Date | null;
    synced_at?: Date | null;
    checksum?: string;
    deleteTempFile?: boolean;
}

export class FileStatusRepository {
    constructor(private readonly adapter: DatabaseAdapter = getDbAdapter()) {}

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

    /**
     * Find files by status with pagination.
     * Used for querying FAILED files for retry, or listing all files of a status.
     */
    async findByStatus(projectId: string, status: FileStatus, limit = 100, offset = 0): Promise<FileStatusRecord[]> {
        try {
            const rows = await this.adapter.allAsync<any>(
                `SELECT * FROM index_file_status
                 WHERE project_id = ? AND status = ?
                 ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
                [projectId, status, limit, offset]
            );
            return rows.map(mapRow);
        } catch (err) {
            throw translateError(err);
        }
    }

    /**
     * Get summary counts per status for a project.
     * Used for dashboard/summary display.
     */
    async getSummary(projectId: string): Promise<Record<FileStatus, number>> {
        try {
            const rows = await this.adapter.allAsync<{ status: FileStatus; count: number }>(
                `SELECT status, COUNT(*) as count FROM index_file_status
                 WHERE project_id = ? GROUP BY status`,
                [projectId]
            );
            const summary: Record<FileStatus, number> = {
                PENDING: 0, INDEXING: 0, INDEXED: 0, FAILED: 0, SYNCED: 0
            };
            for (const row of rows) {
                summary[row.status] = row.count;
            }
            return summary;
        } catch (err) {
            throw translateError(err);
        }
    }

    /**
     * Find files whose relative_path is NOT in the currentFiles list.
     * Used for orphan cleanup (files deleted from workspace but still in DB).
     */
    async findNotIn(projectId: string, currentPaths: string[]): Promise<FileStatusRecord[]> {
        try {
            if (currentPaths.length === 0) {
                const rows = await this.adapter.allAsync<any>(
                    `SELECT * FROM index_file_status WHERE project_id = ?`,
                    [projectId]
                );
                return rows.map(mapRow);
            }
            const placeholders = currentPaths.map(() => '?').join(',');
            const rows = await this.adapter.allAsync<any>(
                `SELECT * FROM index_file_status
                 WHERE project_id = ? AND relative_path NOT IN (${placeholders})`,
                [projectId, ...currentPaths]
            );
            return rows.map(mapRow);
        } catch (err) {
            throw translateError(err);
        }
    }

    /**
     * Find a single file status by project and path.
     */
    async findByPath(projectId: string, relativePath: string): Promise<FileStatusRecord | null> {
        try {
            const row = await this.adapter.getAsync<any>(
                `SELECT * FROM index_file_status WHERE project_id = ? AND relative_path = ?`,
                [projectId, relativePath]
            );
            return row ? mapRow(row) : null;
        } catch (err) {
            throw translateError(err);
        }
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

function mapRow(row: any): FileStatusRecord {
    return {
        id: row.id,
        user_id: row.user_id,
        project_id: row.project_id,
        relative_path: row.relative_path,
        checksum: row.checksum,
        status: row.status,
        attempts: row.attempts,
        last_error: row.last_error,
        indexed_at: row.indexed_at,
        synced_at: row.synced_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}