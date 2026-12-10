import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MemoryEngine } from '../../engine/core.js';
import { handleSyncCode, type SyncCodeResult } from '../sync-code.js';

const repositoryMocks = vi.hoisted(() => ({
    findActive: vi.fn(),
    updateStatus: vi.fn(),
    epochTrigger: vi.fn(),
}));

vi.mock('../../../../database/repositories/IndexOperationRepository.js', () => ({
    IndexOperationRepository: vi.fn(function () {
        return { findActive: repositoryMocks.findActive };
    }),
}));

vi.mock('../../../../database/repositories/FileStatusRepository.js', () => ({
    FileStatusRepository: vi.fn(function () {
        return { updateStatus: repositoryMocks.updateStatus };
    }),
}));

vi.mock('../../evolution/EpochService.js', () => ({
    EpochService: vi.fn(function () {
        return { trigger: repositoryMocks.epochTrigger };
    }),
}));

const createMockEngine = () => {
    const mockAdapter = {
        getAsync: vi.fn().mockResolvedValue(null),
        runAsync: vi.fn().mockResolvedValue({ changes: 1 }),
        allAsync: vi.fn().mockResolvedValue([]),
    };
    const mockEngine = {
        getAdapter: vi.fn().mockReturnValue(mockAdapter),
        insert: vi.fn().mockResolvedValue(1),
        search: vi.fn().mockResolvedValue([]),
        addEdge: vi.fn().mockResolvedValue(undefined),
    } as unknown as MemoryEngine;
    return { mockEngine, mockAdapter };
};

const CLASS_SYMBOL = {
    id: 1,
    name: 'TestClass',
    kind: 'class',
    filePath: 'src/test.ts',
    startLine: 1,
    endLine: 10,
    signature: 'class TestClass',
    docComment: 'Test class',
};

describe('handleSyncCode', () => {
    let mockEngine: any;
    let mockAdapter: any;
    let mockQueryLayer: any;

    beforeEach(() => {
        vi.clearAllMocks();
        repositoryMocks.findActive.mockResolvedValue(null);
        repositoryMocks.updateStatus.mockResolvedValue(undefined);
        repositoryMocks.epochTrigger.mockResolvedValue(undefined);
        const engine = createMockEngine();
        mockEngine = engine.mockEngine;
        mockAdapter = engine.mockAdapter;
        mockQueryLayer = { findSymbols: vi.fn().mockResolvedValue([]) };
    });

    it('should return error when queryLayer is undefined', async () => {
        const result = await handleSyncCode(mockEngine, undefined, '', {});
        const parsed = JSON.parse(result) as SyncCodeResult;
        expect(parsed.status).toBe('error');
        expect(parsed.error).toContain('queryLayer');
    });

    it('should return indexing status and remaining files when index is running', async () => {
        repositoryMocks.findActive.mockResolvedValue({ status: 'running', total: 200, current: 50 });
        const result = await handleSyncCode(mockEngine, mockQueryLayer, '', {
            __projectId: 'proj-1', __userId: 'user-1',
        });
        const parsed = JSON.parse(result) as SyncCodeResult;
        expect(parsed.status).toBe('indexing');
        expect(parsed.pending).toBe(150);
    });

    it('should return completed with 0 symbols when no symbols found', async () => {
        const result = await handleSyncCode(mockEngine, mockQueryLayer, '', {
            __projectId: 'proj-1', __userId: 'user-1',
        });
        const parsed = JSON.parse(result) as SyncCodeResult;
        expect(parsed.status).toBe('completed');
        expect(parsed.symbolCount).toBe(0);
        expect(parsed.reason).toContain('No TypeScript/Java/Pega classes');
    });

    it('should return completed with symbols when symbols found', async () => {
        mockQueryLayer.findSymbols
            .mockResolvedValueOnce([CLASS_SYMBOL])
            .mockResolvedValueOnce([]);
        mockAdapter.getAsync.mockResolvedValue(null);
        const result = await handleSyncCode(mockEngine, mockQueryLayer, '', {
            __projectId: 'proj-1', __userId: 'user-1',
        });
        const parsed = JSON.parse(result) as SyncCodeResult;
        expect(parsed.status).toBe('completed');
        expect(parsed.symbolCount).toBe(1);
        expect(parsed.symbols).toHaveLength(1);
        expect(parsed.symbols![0].name).toBe('TestClass');
    });

    it('should filter by kind when specified', async () => {
        await handleSyncCode(mockEngine, mockQueryLayer, '', {
            __projectId: 'proj-1', __userId: 'user-1', kind: 'interface', limit: 100,
        });
        expect(mockQueryLayer.findSymbols).toHaveBeenCalledWith('proj-1', '', 'interface', 100);
    });

    it('should update file status to SYNCED for synced files', async () => {
        mockQueryLayer.findSymbols
            .mockResolvedValueOnce([CLASS_SYMBOL])
            .mockResolvedValueOnce([]);
        mockAdapter.getAsync.mockResolvedValue(null);
        await handleSyncCode(mockEngine, mockQueryLayer, '', {
            __projectId: 'proj-1', __userId: 'user-1',
        });
        expect(repositoryMocks.updateStatus).toHaveBeenCalledWith(
            'proj-1',
            'src/test.ts',
            'SYNCED',
            expect.objectContaining({ synced_at: expect.any(Date) }),
        );
    });
});
