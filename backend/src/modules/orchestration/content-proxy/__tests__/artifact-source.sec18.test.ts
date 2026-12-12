/**
 * SEC-18 regression — artifact fetchHttp must validate the URL (SSRF) and every redirect hop.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readLocation } from '../artifact-source.js';

describe('SEC-18: artifact URL fetch', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  it.each(['http://169.254.169.254/latest/meta-data', 'http://127.0.0.1:9/x', 'http://localhost/x'])(
    'does not fetch %s', async (url) => {
      expect(await readLocation(url, {})).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

  it('fetches a public IP literal with redirect:manual', async () => {
    fetchMock.mockResolvedValue(new Response(Buffer.from('abc'), { status: 200 }));
    const buf = await readLocation('http://93.184.216.34/a.bin', {});
    expect(buf?.toString()).toBe('abc');
    expect(fetchMock.mock.calls[0][1].redirect).toBe('manual');
  });

  it('refuses a redirect to an internal host', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }));
    expect(await readLocation('http://93.184.216.34/a', {})).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('follows a redirect to another validated public host', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://93.184.216.35/b' } }))
      .mockResolvedValueOnce(new Response(Buffer.from('ok'), { status: 200 }));
    expect((await readLocation('http://93.184.216.34/a', {}))?.toString()).toBe('ok');
  });

  it('gives up after too many redirects', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 302, headers: { location: 'http://93.184.216.34/loop' } }));
    expect(await readLocation('http://93.184.216.34/a', {})).toBeNull();
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(4);
  });
});
