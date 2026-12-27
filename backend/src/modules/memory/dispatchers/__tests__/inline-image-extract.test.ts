import { describe, it, expect, vi } from 'vitest';
import { extractInlineBase64Images } from '../inline-image-extract.js';

describe('extractInlineBase64Images', () => {
  const tinyPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

  it('fast-paths plain markdown without data:image/ URIs', async () => {
    const reader = vi.fn();
    const res = await extractInlineBase64Images('# Hello\nNo images here.', 'doc.md', undefined, reader);
    expect(res).toEqual({ text: '# Hello\nNo images here.', imagesFound: 0, imagesDescribed: 0, imagesStripped: 0 });
    expect(reader).not.toHaveBeenCalled();
  });

  it('replaces markdown inline base64 image with extracted multimodal text when reader succeeds', async () => {
    const reader = vi.fn(async () => ({ ok: true as const, text: 'Architecture diagram showing API and DB.' }));
    const md = `Intro\n![System Architecture](data:image/png;base64,${tinyPngB64})\nOutro`;
    const res = await extractInlineBase64Images(md, 'TDD-embedded.md', undefined, reader);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(reader).toHaveBeenCalledWith(
      { filePath: 'TDD-embedded.md#image-1.png', ext: '.png', contentBase64: tinyPngB64 },
      undefined,
    );
    expect(res.imagesFound).toBe(1);
    expect(res.imagesDescribed).toBe(1);
    expect(res.imagesStripped).toBe(0);
    expect(res.text).not.toContain('data:image/');
    expect(res.text).toContain('[Image 1: System Architecture — Architecture diagram showing API and DB.]');
  });

  it('replaces HTML <img> base64 URI with compact placeholder when multimodal reader refuses/fails', async () => {
    const reader = vi.fn(async () => ({ ok: false as const, response: '{"status":"rejected"}' }));
    const html = `<p>See <img alt="Flowchart" src="data:image/jpeg;base64,${tinyPngB64}" /> below</p>`;
    const res = await extractInlineBase64Images(html, 'FSD-embedded.md', undefined, reader);
    expect(res.imagesFound).toBe(1);
    expect(res.imagesDescribed).toBe(0);
    expect(res.imagesStripped).toBe(1);
    expect(res.text).not.toContain('data:image/');
    expect(res.text).toContain('[Image 1: Flowchart (base64 omitted, ~1 KB)]');
  });
});
