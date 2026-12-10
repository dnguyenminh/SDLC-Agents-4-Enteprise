/**
 * sync-code.ts — Syncs code symbols from QueryLayer into KB knowledge_entries.
 * SA4E-449: Returns structured response with status indexing/completed/error.
 * SA4E-53: converted to async for PostgreSQL compatibility.
 */

import type { MemoryEngine } from '../engine/core.js';
import type { QueryLayer } from '../../../engine/query/query-layer.js';
import { EpochService } from '../evolution/EpochService.js';
import { IndexOperationRepository } from '../../../database/repositories/IndexOperationRepository.js';
import { FileStatusRepository } from '../../../database/repositories/FileStatusRepository.js';
import pino from 'pino';

type Args = Record<string, unknown>;
const logger = pino({ name: 'sync-code' });

export interface CodeSymbol {
    id: number;
    name: string;
    kind: 'class' | 'interface' | 'function' | 'method';
    filePath: string;
    startLine: number;
    endLine: number;
    signature?: string;
    docComment?: string;
}

export interface SyncCodeResult {
    status: 'indexing' | 'completed' | 'error';
    pending?: number;           // when status === 'indexing'
    symbolCount: number;        // when status === 'completed'
    reason?: string;            // when symbolCount === 0
    symbols?: CodeSymbol[];     // when symbolCount > 0 (optional, for debugging)
    error?: string;             // when status === 'error'
}

export async function handleSyncCode(
    engine: MemoryEngine,
    queryLayer: QueryLayer | undefined,
    workspace: string,
    a: Args
): Promise<string> {  // Returns JSON string for MCP content

    if (!queryLayer) {
        return JSON.stringify({
            status: 'error',
            error: 'mem_sync_code requires queryLayer (code indexer not available)'
        } as SyncCodeResult);
    }

    const projectId = a.__projectId as string | undefined;
    const limit = (a.limit as number) ?? 10000;
    const kind = a.kind as string | undefined;
    const userId = (a.__userId as string) ?? (a._projectContext as { userId?: string } | undefined)?.userId ?? '';

    // Check if index is still running for this project/tenant
    const indexOpRepo = new IndexOperationRepository(engine.getAdapter());
    const activeOp = await indexOpRepo.findActive(userId, projectId ?? '');

    if (activeOp && activeOp.status === 'running') {
        return JSON.stringify({
            status: 'indexing',
            pending: Math.max(activeOp.total - activeOp.current, 0),
        } as SyncCodeResult);
    }

    // Query symbols
    let symbols: any[];
    if (kind) {
        symbols = await queryLayer.findSymbols(projectId, '', kind, limit);
    } else {
        const classes = await queryLayer.findSymbols(projectId, '', 'class', Math.floor(limit / 2));
        const interfaces = await queryLayer.findSymbols(projectId, '', 'interface', Math.floor(limit / 2));
        symbols = [...classes, ...interfaces];
    }

    if (symbols.length === 0) {
        return JSON.stringify({
            status: 'completed',
            symbolCount: 0,
            reason: 'No TypeScript/Java/Pega classes or interfaces found in indexed files',
        } as SyncCodeResult);
    }

    const adapter = engine.getAdapter();

    const created: Array<[number, any]> = [];
    for (const sym of symbols) {
        const summary = `${sym.kind}: ${sym.name} (${sym.filePath})`;
        const exists = await adapter.getAsync<{ id: number }>(
            `SELECT id FROM knowledge_entries WHERE type = 'CODE_ENTITY' AND source = ? AND summary = ?`,
            [sym.filePath, summary],
        );
        if (exists) continue;

        const parts = [`${sym.kind} ${sym.name}`];
        if (sym.signature) parts.push(`Signature: ${sym.signature}`);
        parts.push(`File: ${sym.filePath} (lines ${sym.startLine}-${sym.endLine})`);
        if (sym.parentSymbol) parts.push(`Parent: ${sym.parentSymbol}`);
        if (sym.docComment) parts.push(`Doc: ${sym.docComment}`);
        const content = parts.join('\n');

        const id = await engine.insert({
            content,
            summary,
            type: 'CODE_ENTITY',
            tier: 'SEMANTIC',
            scope: 'PROJECT',
            user_id: userId,
            project_id: projectId ?? null,
            source: sym.filePath,
            tags: `${sym.kind},${sym.name},code`,
        });
        created.push([id, sym]);
    }

    let linked = 0;
    for (const [codeId, sym] of created) {
        const results = await engine.search(sym.name, 5);
        const relatedIds = results
            .filter(r => r.entry.type !== 'CODE_ENTITY')
            .map(r => r.entry.id)
            .slice(0, 3);

        for (const docId of relatedIds) {
            const exists = await adapter.getAsync<{ id: number }>(
                `SELECT id FROM knowledge_graph_edges WHERE source_id = ? AND target_id = ? AND relation = ?`,
                [codeId, docId, 'IMPLEMENTED_BY'],
            );
            if (!exists) {
                await engine.addEdge(codeId, docId, 'IMPLEMENTED_BY');
                linked++;
            }
        }
    }

    // Update per-file status to SYNCED for synced files
    if (projectId && created.length > 0) {
        const fileStatusRepo = new FileStatusRepository(adapter);
        for (const [, sym] of created) {
            try {
                await fileStatusRepo.updateStatus(projectId, sym.filePath, 'SYNCED', {
                    synced_at: new Date(),
                });
            } catch (err) {
                logger.warn({ err, filePath: sym.filePath }, '[sync-code] Failed to update file status to SYNCED');
            }
        }
    }

    if (created.length > 0) {
        const epochSvc = new EpochService(adapter, logger);
        const epochId = `epoch-sync-${Date.now()}`;
        epochSvc.trigger('CODE_SYNC', epochId).catch((err: unknown) => {
            logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Auto epoch trigger failed');
        });
    }

    return JSON.stringify({
        status: 'completed',
        symbolCount: created.length,
        symbols: created.map(([id, sym]) => ({ id, ...sym })),
    } as SyncCodeResult);
}