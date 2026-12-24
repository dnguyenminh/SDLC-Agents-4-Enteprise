/**
 * SA4E-478 AC1.8.4/5 — WebFetcher: allowlist + SSRF-safe fetch of one page. Every hop (the first URL and
 * each redirect) is re-validated (scheme/port, allowlist, DNS → public address, pinned connect); the chain is
 * bounded; transient failures (network, 5xx, 429) are retried with exponential backoff; any breach fails
 * explicitly and returns NO partial page.
 */
import { DEFAULT_FETCH_POLICY, isHostAllowed, parseWebUrl, resolvePublicAddress } from './SsrfGuard.js';
import { pinnedGet, type RawResponse } from './web-http.js';
import { WebFetchError, type FetchedPage, type WebFetchPolicy, type WebFetchSettings } from './models/WebIngestTypes.js';

const BACKOFF_BASE_MS = 200; // doubles per retry, capped below
const BACKOFF_CAP_MS = 5000;

export class WebFetcher {
  constructor(private readonly policy: WebFetchPolicy = DEFAULT_FETCH_POLICY) {}

  /** Fetch the page behind `rawUrl`. @throws WebFetchError (status + reason) — never a partial result */
  async fetch(rawUrl: string, settings: WebFetchSettings): Promise<FetchedPage> {
    let current = rawUrl;
    for (let hop = 0; hop <= settings.maxRedirects; hop++) {
      const url = this.validate(current, settings);
      const raw = await this.getWithRetry(url, settings);
      if (raw.status >= 300 && raw.status < 400 && raw.location) { current = new URL(raw.location, url).href; continue; }
      if (raw.status >= 300) throw new WebFetchError('FETCH_FAILED', `HTTP ${raw.status}`);
      return toPage(url.href, raw);
    }
    throw new WebFetchError('REDIRECT_LIMIT', `more than ${settings.maxRedirects} redirects`);
  }

  /** Scheme/port + allowlist for one URL (before any request). @throws WebFetchError */
  validate(raw: string, settings: WebFetchSettings): URL {
    const url = parseWebUrl(raw, this.policy);
    if (!isHostAllowed(url.hostname, settings.allowlist)) throw new WebFetchError('DOMAIN_NOT_ALLOWED', 'the host is not in the web-ingest allowlist');
    return url;
  }

  /** Resolve + validate the address, then GET with retries on transient failures. */
  private async getWithRetry(url: URL, settings: WebFetchSettings): Promise<RawResponse> {
    let last: WebFetchError | null = null;
    for (let attempt = 0; attempt <= settings.retries; attempt++) {
      if (attempt > 0) await this.policy.sleep(Math.min(BACKOFF_BASE_MS * 2 ** (attempt - 1), BACKOFF_CAP_MS));
      const address = await resolvePublicAddress(url.hostname, this.policy); // re-checked per attempt: no stale pin
      try {
        const res = await pinnedGet(url, address, settings.maxBytes, settings.timeoutMs);
        if (res.status !== 429 && res.status < 500) return res;
        last = new WebFetchError('FETCH_FAILED', `HTTP ${res.status}`);
      } catch (err) {
        if (!(err instanceof WebFetchError) || !isTransient(err)) throw err;
        last = err;
      }
    }
    throw last ?? new WebFetchError('FETCH_FAILED', 'fetch failed');
  }
}

/** Only network faults and timeouts are retried; policy refusals never are. */
function isTransient(err: WebFetchError): boolean {
  return err.status === 'FETCH_FAILED' || err.status === 'TIMEOUT';
}

/** Decode the body per the declared charset (utf-8 default); an unknown charset is an explicit failure. */
function toPage(finalUrl: string, raw: RawResponse): FetchedPage {
  const charset = /charset=([\w-]+)/i.exec(raw.contentType)?.[1] ?? 'utf-8';
  let text: string;
  try { text = new TextDecoder(charset).decode(raw.body); } catch {
    throw new WebFetchError('FETCH_FAILED', `unsupported charset "${charset}"`);
  }
  return { finalUrl, contentType: raw.contentType.split(';')[0].trim().toLowerCase(), text, bytes: raw.body.length };
}
