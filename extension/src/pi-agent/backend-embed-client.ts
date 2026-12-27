/**
 * Lightweight client for backend `POST /api/embeddings/embed` so the extension
 * reuses the server's multilingual ONNX model without bundling ONNX into VS Code.
 */
export interface BackendEmbedClientOptions {
  baseUrl: string;
  getAuthHeaders?: () => Record<string, string>;
  fetchImpl?: typeof fetch;
}

export type EmbedBatchFn = (texts: string[], signal?: AbortSignal) => Promise<number[][]>;

/** Build an `EmbedBatchFn` suitable for `scoreDomainsWithEmbedding`. */
export function createBackendEmbedFn(opts: BackendEmbedClientOptions): EmbedBatchFn {
  const baseUrl = opts.baseUrl.replace(/\/+$/, '');
  const fetchFn = opts.fetchImpl ?? fetch;
  return async (texts: string[], signal?: AbortSignal): Promise<number[][]> => {
    if (!texts.length) return [];
    const authHeaders = opts.getAuthHeaders ? opts.getAuthHeaders() : {};
    const res = await fetchFn(`${baseUrl}/api/embeddings/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders },
      body: JSON.stringify({ texts }),
      signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from /api/embeddings/embed`);
    const data = (await res.json()) as { vectors?: unknown };
    if (!Array.isArray(data.vectors) || data.vectors.length !== texts.length) {
      throw new Error('Malformed vectors payload from /api/embeddings/embed');
    }
    return data.vectors as number[][];
  };
}
