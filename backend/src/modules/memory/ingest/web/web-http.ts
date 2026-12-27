/**
 * SA4E-478 AC1.8.4/5 — one pinned HTTP request: the connection goes to the ALREADY-VALIDATED address
 * (custom lookup ⇒ no second DNS resolution), redirects are never followed here, the body is read with a
 * hard byte cap and a deadline, identity encoding only (no decompression bombs).
 */
import { Agent, request } from 'undici';
import { WebFetchError } from './models/WebIngestTypes.js';

/** Content types accepted for ingest (checked BEFORE the body is read). */
export const ALLOWED_CONTENT_TYPES = ['text/html', 'application/xhtml+xml', 'text/plain', 'text/markdown'] as const;

/** One raw response: status, lower-cased headers and the (size-capped) body bytes. */
export interface RawResponse { status: number; location?: string; contentType: string; body: Buffer }

/** A dispatcher whose DNS lookup always answers with the pinned (validated) address. */
function pinnedAgent(address: string): Agent {
  const family = address.includes(':') ? 6 : 4;
  return new Agent({
    connect: {
      lookup: (_host: string, opts: { all?: boolean }, cb: (...a: unknown[]) => void) =>
        opts?.all ? cb(null, [{ address, family }]) : cb(null, address, family),
    } as never,
  });
}

/** GET `url` against `address`. @throws WebFetchError TIMEOUT / TOO_LARGE / CONTENT_TYPE_NOT_ALLOWED / FETCH_FAILED */
export async function pinnedGet(url: URL, address: string, maxBytes: number, timeoutMs: number): Promise<RawResponse> {
  const agent = pinnedAgent(address);
  try {
    const res = await request(url, {
      dispatcher: agent, method: 'GET', maxRedirections: 0, signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'text/html,text/plain,text/markdown;q=0.9', 'accept-encoding': 'identity', 'user-agent': 'SA4E-KB-WebIngest/1.0' },
    });
    const location = headerOf(res.headers.location);
    const contentType = headerOf(res.headers['content-type']);
    if (res.statusCode >= 300 && res.statusCode < 400) { discard(res.body); return { status: res.statusCode, location, contentType, body: Buffer.alloc(0) }; }
    if (res.statusCode >= 400) { discard(res.body); return { status: res.statusCode, contentType, body: Buffer.alloc(0) }; }
    assertContentType(contentType);
    assertDeclaredSize(headerOf(res.headers['content-length']), maxBytes);
    return { status: res.statusCode, contentType, body: await readCapped(res.body, maxBytes) };
  } catch (err) {
    throw toFetchError(err);
  } finally {
    await agent.close();
  }
}

/** Drop an unread body. undici emits an AbortError on a destroyed body; it is expected here (we chose to stop), so it is absorbed. */
function discard(body: { on(e: 'error', f: () => void): unknown; destroy(): unknown }): void {
  body.on('error', () => undefined);
  body.destroy();
}

const headerOf = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? '';

function assertContentType(contentType: string): void {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_CONTENT_TYPES.includes(mime as never)) throw new WebFetchError('CONTENT_TYPE_NOT_ALLOWED', `content-type "${mime || '(none)'}" is not allowed`);
}

function assertDeclaredSize(declared: string, maxBytes: number): void {
  if (declared && Number(declared) > maxBytes) throw new WebFetchError('TOO_LARGE', `declared size ${declared} exceeds ${maxBytes} bytes`);
}

/** Read the body; the moment the cap is crossed the stream is destroyed and nothing is returned. */
async function readCapped(body: AsyncIterable<Buffer> & { destroy(): unknown; on(e: 'error', f: () => void): unknown }, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of body) {
    total += chunk.length;
    if (total > maxBytes) { discard(body); throw new WebFetchError('TOO_LARGE', `body exceeds ${maxBytes} bytes`); }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Map a transport error to an explicit status (a timeout is its own status). */
function toFetchError(err: unknown): WebFetchError {
  if (err instanceof WebFetchError) return err;
  const e = err as { name?: string; code?: string; message?: string };
  if (e.name === 'TimeoutError' || e.name === 'AbortError' || e.code === 'UND_ERR_HEADERS_TIMEOUT' || e.code === 'UND_ERR_BODY_TIMEOUT') {
    return new WebFetchError('TIMEOUT', 'the fetch exceeded its deadline');
  }
  return new WebFetchError('FETCH_FAILED', `network error: ${e.code ?? e.message ?? 'unknown'}`);
}
