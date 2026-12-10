/**
 * SA4E-449 — Shared types for FileStatusRepository (BR-18 file-size split).
 * Extracted from FileStatusRepository.ts to keep each module <= 200 lines.
 * Re-exported by FileStatusRepository.ts so the public API stays unchanged.
 */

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
