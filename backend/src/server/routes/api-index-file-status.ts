/**
 * SA4E-449 — Per-file status query and retry endpoints.
 * GET /api/index/file-status — Query per-file indexing status with filters
 * POST /api/index/retry-failed — Retry failed files (reset to PENDING)
 */

import type { Context } from 'hono';
import type { Logger } from 'pino';
import type { ModuleRegistry } from '../../modules/ModuleRegistry.js';
import type { CodeIntelModule } from '../../modules/code-intel/CodeIntelModule.js';
import { FileStatusRepository, type FileStatus } from '../../database/repositories/FileStatusRepository.js';
import { requireIndexPermission, verifyIndexProjectBinding } from './api-index-auth.js';
import { resolveRequestScope } from './api-index-handlers.js';
import { indexError } from './api-index-handlers.js';

/**
 * GET /api/index/file-status — Query per-file indexing status with filters.
 * Query params: projectId (required), status (optional), limit (optional, default 100), offset (optional, default 0)
 */
export async function handleFileStatus(c: Context, registry: ModuleRegistry, logger: Logger, userId: string) {
    try {
        const scope = resolveRequestScope(c);
        const projectId = c.req.query('projectId') || scope.projectId;

        if (!projectId) {
            return c.json({ error: 'projectId is required', details: 'Query parameter projectId must be provided', action: 'Include projectId in query string' }, 400);
        }

        // SA4E-300 SEC: global read gate + tenant binding
        const forbidden = await requireIndexPermission(c, userId, 'KB_READ', logger);
        if (forbidden) return forbidden;
        const bindingDenied = await verifyIndexProjectBinding(c, projectId, logger);
        if (bindingDenied) return bindingDenied;

        const statusFilter = c.req.query('status') as FileStatus | undefined;
        const limit = Math.min(parseInt(c.req.query('limit') || '100', 10), 1000);
        const offset = parseInt(c.req.query('offset') || '0', 10);

        const codeIntel = registry.getModule('codeIntel') as CodeIntelModule | undefined;
        if (!codeIntel || codeIntel.status !== 'ready') {
            return c.json({ error: 'Code intelligence not ready', details: 'Indexing engine is initializing', action: 'Retry after a short delay' }, 503);
        }
        const indexer = codeIntel.getIndexer();
        if (!indexer) {
            return c.json({ error: 'Code intelligence not ready', details: 'Indexing engine not available', action: 'Retry after a short delay' }, 503);
        }

        const fileStatusRepo = new FileStatusRepository(indexer.getAdapter());

        let files: any[];
        if (statusFilter) {
            files = await fileStatusRepo.findByStatus(projectId, statusFilter, limit, offset);
        } else {
            // Get all statuses by querying each
            const statuses: FileStatus[] = ['PENDING', 'INDEXING', 'INDEXED', 'FAILED', 'SYNCED'];
            const allFiles: any[] = [];
            for (const s of statuses) {
                const batch = await fileStatusRepo.findByStatus(projectId, s, limit, offset);
                allFiles.push(...batch);
            }
            // Sort by updated_at desc
            allFiles.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
            files = allFiles.slice(0, limit);
        }

        const summary = await fileStatusRepo.getSummary(projectId);

        return c.json({
            files: files.map(f => ({
                fileId: f.id,
                projectId: f.project_id,
                relativePath: f.relative_path,
                checksum: f.checksum,
                status: f.status,
                attempts: f.attempts,
                lastError: f.last_error,
                indexedAt: f.indexed_at,
                syncedAt: f.synced_at,
                createdAt: f.created_at,
                updatedAt: f.updated_at,
            })),
            total: files.length,
            summary,
        });
    } catch (err: any) {
        return indexError(c, err, logger, 'Error querying file status');
    }
}

/**
 * POST /api/index/retry-failed — Retry failed files (reset to PENDING).
 * Body: { projectId: string, fileIds?: string[] }
 * Only files with attempts < MAX_INDEX_RETRIES (5) are eligible.
 */
export async function handleRetryFailed(c: Context, registry: ModuleRegistry, logger: Logger, userId: string) {
    try {
        const body = await c.req.json<{ projectId?: string; fileIds?: string[] }>();
        const projectId = body.projectId;

        if (!projectId) {
            return c.json({ error: 'projectId is required', details: 'Request body must contain a non-empty projectId field', action: 'Include projectId in request body' }, 400);
        }

        // SA4E-300 SEC: global write gate + tenant binding
        const forbidden = await requireIndexPermission(c, userId, 'KB_WRITE', logger);
        if (forbidden) return forbidden;
        const bindingDenied = await verifyIndexProjectBinding(c, projectId, logger);
        if (bindingDenied) return bindingDenied;

        const codeIntel = registry.getModule('codeIntel') as CodeIntelModule | undefined;
        if (!codeIntel || codeIntel.status !== 'ready') {
            return c.json({ error: 'Code intelligence not ready', details: 'Indexing engine is initializing', action: 'Retry after a short delay' }, 503);
        }
        const indexer = codeIntel.getIndexer();
        if (!indexer) {
            return c.json({ error: 'Code intelligence not ready', details: 'Indexing engine not available', action: 'Retry after a short delay' }, 503);
        }

        const fileStatusRepo = new FileStatusRepository(indexer.getAdapter());
        const retried = await fileStatusRepo.resetFailedForRetry(projectId, body.fileIds);

        logger.info({ projectId, retried, fileIds: body.fileIds }, '[file-status] Retry triggered for failed files');

        return c.json({
            retried,
            message: `Retry triggered for ${retried} failed files`,
        });
    } catch (err: any) {
        return indexError(c, err, logger, 'Error retrying failed files');
    }
}