/**
 * SA4E-449 — FileStatusRepository unit tests.
 * Tests CRUD operations, status transitions, and per-file status tracking.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DatabaseAdapter } from '../../adapters/DatabaseAdapter.js';
import { FileStatusRepository, type FileStatus, type FileStatusRecord } from '../FileStatusRepository.js';

// Mock DatabaseAdapter
const createMockAdapter = () => {
    const mockAdapter = {
        getEngine: vi.fn().mockReturnValue('sqlite'),
        runAsync: vi.fn().mockResolvedValue({ changes: 1 }),
        allAsync: vi.fn().mockResolvedValue([]),
        getAsync: vi.fn().mockResolvedValue(null),
        execAsync: vi.fn().mockResolvedValue(undefined),
    } as unknown as DatabaseAdapter;
    return mockAdapter;
};

describe('FileStatusRepository', () => {
    let repo: FileStatusRepository;
    let mockAdapter: ReturnType<typeof createMockAdapter>;

    beforeEach(() => {
        mockAdapter = createMockAdapter();
        repo = new FileStatusRepository(mockAdapter);
        vi.clearAllMocks();
    });

    describe('upsert', () => {
        it('should insert a new file status record with default values', async () => {
            const record = {
                user_id: 'user-1',
                project_id: 'proj-1',
                relative_path: 'src/main.ts',
                checksum: 'abc123',
            };

            await repo.upsert(record);

            expect(mockAdapter.runAsync).toHaveBeenCalled();
            const call = mockAdapter.runAsync.mock.calls[0];
            expect(call[0]).toContain('INSERT OR REPLACE INTO index_file_status');
            // Check that status defaults to PENDING
            expect(call[1]).toContain('PENDING');
            // Check that attempts defaults to 0
            expect(call[1]).toContain(0);
        });

        it('should use provided status and attempts', async () => {
            const record = {
                user_id: 'user-1',
                project_id: 'proj-1',
                relative_path: 'src/main.ts',
                checksum: 'abc123',
                status: 'INDEXED' as FileStatus,
                attempts: 2,
            };

            await repo.upsert(record);

            const call = mockAdapter.runAsync.mock.calls[0];
            expect(call[1]).toContain('INDEXED');
            expect(call[1]).toContain(2);
        });
    });

    describe('updateStatus', () => {
        it('should update status and increment attempts', async () => {
            await repo.updateStatus('proj-1', 'src/main.ts', 'FAILED', {
                attempts: { increment: 1 },
                last_error: 'Parse error',
            });

            expect(mockAdapter.runAsync).toHaveBeenCalled();
            const call = mockAdapter.runAsync.mock.calls[0];
            expect(call[0]).toContain('UPDATE index_file_status SET');
            expect(call[0]).toContain('status = ?');
            expect(call[0]).toContain('attempts = attempts + ?');
        });

        it('should set indexed_at and delete temp file when transitioning to INDEXED', async () => {
            await repo.updateStatus('proj-1', 'src/main.ts', 'INDEXED', {
                indexed_at: new Date('2026-01-01'),
                deleteTempFile: true,
            });

            expect(mockAdapter.runAsync).toHaveBeenCalled();
            const call = mockAdapter.runAsync.mock.calls[0];
            expect(call[0]).toContain('indexed_at = ?');
        });

        it('should set synced_at when transitioning to SYNCED', async () => {
            await repo.updateStatus('proj-1', 'src/main.ts', 'SYNCED', {
                synced_at: new Date('2026-01-01'),
            });

            expect(mockAdapter.runAsync).toHaveBeenCalled();
            const call = mockAdapter.runAsync.mock.calls[0];
            expect(call[0]).toContain('synced_at = ?');
        });
    });

    describe('findByStatus', () => {
        it('should return files with matching status', async () => {
            const mockRows = [
                { id: '1', user_id: 'user-1', project_id: 'proj-1', relative_path: 'a.ts', checksum: 'abc', status: 'FAILED', attempts: 1, last_error: 'err', indexed_at: null, synced_at: null, created_at: '2026-01-01', updated_at: '2026-01-01' },
            ];
            mockAdapter.allAsync.mockResolvedValue(mockRows);

            const result = await repo.findByStatus('proj-1', 'FAILED');

            expect(result).toHaveLength(1);
            expect(result[0].status).toBe('FAILED');
            expect(result[0].attempts).toBe(1);
        });

        it('should respect limit and offset', async () => {
            await repo.findByStatus('proj-1', 'FAILED', 50, 10);

            const call = mockAdapter.allAsync.mock.calls[0];
            expect(call[0]).toContain('LIMIT ? OFFSET ?');
            expect(call[1]).toEqual(['proj-1', 'FAILED', 50, 10]);
        });
    });

    describe('getSummary', () => {
        it('should return counts per status', async () => {
            const mockRows = [
                { status: 'PENDING', count: 5 },
                { status: 'INDEXED', count: 10 },
                { status: 'FAILED', count: 2 },
            ];
            mockAdapter.allAsync.mockResolvedValue(mockRows);

            const result = await repo.getSummary('proj-1');

            expect(result.PENDING).toBe(5);
            expect(result.INDEXED).toBe(10);
            expect(result.FAILED).toBe(2);
            expect(result.INDEXING).toBe(0);
            expect(result.SYNCED).toBe(0);
        });
    });

    describe('findNotIn', () => {
        it('should return files not in current paths', async () => {
            const mockRows = [
                { id: '1', user_id: 'user-1', project_id: 'proj-1', relative_path: 'old.ts', checksum: 'abc', status: 'INDEXED', attempts: 0, last_error: null, indexed_at: '2026-01-01', synced_at: null, created_at: '2026-01-01', updated_at: '2026-01-01' },
            ];
            mockAdapter.allAsync.mockResolvedValue(mockRows);

            const result = await repo.findNotIn('proj-1', ['src/new.ts']);

            expect(result).toHaveLength(1);
            expect(result[0].relative_path).toBe('old.ts');
        });

        it('should return all files when currentPaths is empty', async () => {
            const mockRows = [
                { id: '1', user_id: 'user-1', project_id: 'proj-1', relative_path: 'a.ts', checksum: 'abc', status: 'INDEXED', attempts: 0, last_error: null, indexed_at: '2026-01-01', synced_at: null, created_at: '2026-01-01', updated_at: '2026-01-01' },
            ];
            mockAdapter.allAsync.mockResolvedValue(mockRows);

            const result = await repo.findNotIn('proj-1', []);

            expect(result).toHaveLength(1);
        });
    });

    describe('resetFailedForRetry', () => {
        it('should reset failed files to PENDING with attempts < maxRetries', async () => {
            mockAdapter.runAsync.mockResolvedValue({ changes: 3 });

            const result = await repo.resetFailedForRetry('proj-1', undefined, 5);

            expect(result).toBe(3);
            expect(mockAdapter.runAsync).toHaveBeenCalled();
            const call = mockAdapter.runAsync.mock.calls[0];
            expect(call[0]).toContain("status = 'PENDING'");
            expect(call[0]).toContain('attempts < ?');
        });

        it('should only reset specific fileIds when provided', async () => {
            mockAdapter.runAsync.mockResolvedValue({ changes: 1 });

            const result = await repo.resetFailedForRetry('proj-1', ['file-1', 'file-2'], 5);

            expect(result).toBe(1);
            const call = mockAdapter.runAsync.mock.calls[0];
            expect(call[0]).toContain('id IN (?,?)');
        });
    });
});