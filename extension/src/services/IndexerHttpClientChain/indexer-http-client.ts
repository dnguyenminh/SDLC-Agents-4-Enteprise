/**
 * IndexerHttpClient — public entry class of the BR-18 module chain.
 * Carries the MCP code-symbol sync and Pega KB sync endpoints; all other
 * members are inherited from the segment modules in ./IndexerHttpClientChain/.
 * (Extracted from IndexerHttpClient.ts; behavior unchanged.)
 */
import { getIndexerOutput } from "./state";
import { IndexerHttpClientUpload } from "./upload-api";

export interface FullIndexResult {
    ok: boolean;
    status: number;
    error: string;
    details?: string;
    action?: string;
    operationId?: string;
    projectId?: string;
}

export interface FileStatusEntry {
    fileId: string;
    projectId: string;
    relativePath: string;
    checksum: string;
    status: 'PENDING' | 'INDEXING' | 'INDEXED' | 'FAILED' | 'SYNCED';
    attempts: number;
    lastError: string | null;
    indexedAt: string | null;
    syncedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface FileStatusResponse {
    files: FileStatusEntry[];
    total: number;
    summary: Record<string, number>;
}

export class IndexerHttpClient extends IndexerHttpClientUpload {
    /**
     * Trigger a full re-index on backend after all source files are written.
     * Returns a structured result with operationId so the caller can poll progress.
     */
    async triggerFullIndex(token?: string): Promise<FullIndexResult> {
        return this.triggerFullIndexInternal(token);
    }

    /**
     * Trigger code symbol sync on backend — syncs indexed code symbols into KB knowledge_entries.
     * Calls mem_sync_code via backend MCP endpoint. Auto-triggered after source upload.
     * SA4E-449: Returns structured response with status indexing/completed/error.
     */
    async syncCodeSymbols(): Promise<string | null> {
        const url = `${this.backendUrl}/mcp`;
        const payload = {
            jsonrpc: "2.0",
            id: Date.now(),
            method: "tools/call",
            params: { name: "mem_sync_code", arguments: {} },
        };
        try {
            const response = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Accept": "application/json, text/event-stream" },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(60000),
            });
            if (!response.ok) {
                getIndexerOutput().appendLine(`[IndexerHttpClient] syncCodeSymbols failed with status ${response.status}`);
                return null;
            }
            const text = await response.text();
            try {
                const result = JSON.parse(text) as any;
                const content = result?.result?.content?.[0]?.text;
                return typeof content === "string" ? content : text;
            } catch {
                return text;
            }
        } catch (err) {
            getIndexerOutput().appendLine(`[IndexerHttpClient] syncCodeSymbols failed: ${(err as Error).message}`);
            return null;
        }
    }

    /** SA4E-209: Trigger async Pega sync (POST returns 202, actual sync runs in background). */
    async syncPegaRulesToKb(projectId: string, token?: string): Promise<{ message: string }> {
        const url = `${this.backendUrl}/api/index/sync-pega-rules`;
        const { ok, body } = await this.httpPostJson(url, { projectId }, token);
        if (!ok) return { message: `Pega sync failed: ${body}` };
        try {
            const data = JSON.parse(body);
            return { message: data.message || "Pega sync started" };
        } catch { return { message: body || "Pega sync started" }; }
    }

    /** SA4E-449: Get per-file indexing status for a project. */
    async getFileStatus(projectId: string, token?: string, status?: string): Promise<FileStatusResponse | null> {
        const url = `${this.backendUrl}/api/index/file-status?projectId=${encodeURIComponent(projectId)}${status ? `&status=${encodeURIComponent(status)}` : ''}`;
        try {
            const { ok, body } = await this.httpGet(url, token);
            if (!ok) return null;
            return JSON.parse(body) as FileStatusResponse;
        } catch (err) {
            getIndexerOutput().appendLine(`[IndexerHttpClient] getFileStatus failed: ${(err as Error).message}`);
            return null;
        }
    }

    /** SA4E-449: Retry failed files for a project. */
    async retryFailedFiles(projectId: string, token?: string, fileIds?: string[]): Promise<{ retried: number; message: string } | null> {
        const url = `${this.backendUrl}/api/index/retry-failed`;
        try {
            const { ok, body } = await this.httpPostJson(url, { projectId, fileIds }, token);
            if (!ok) return null;
            return JSON.parse(body) as { retried: number; message: string };
        } catch (err) {
            getIndexerOutput().appendLine(`[IndexerHttpClient] retryFailedFiles failed: ${(err as Error).message}`);
            return null;
        }
    }
}