/**
 * SA4E-449 — Read-only queries for the `index_file_status` table
 * (BR-18 file-size split from FileStatusRepository.ts). Enforces tenant
 * isolation on every query. Implements: UC-002, UC-004, BR-02, BR-03, BR-07.
 */

import type { DatabaseAdapter } from '../adapters/DatabaseAdapter.js';
import { translateError } from '../errors/index.js';
import type { FileStatus, FileStatusRecord } from './file-status-types.js';

/**
 * Internal helper: read-only lookups + aggregates on index_file_status.
 * FileStatusRepository delegates its query methods here.
 */
export class FileStatusQueries {
    constructor(private readonly adapter: DatabaseAdapter) {}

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
