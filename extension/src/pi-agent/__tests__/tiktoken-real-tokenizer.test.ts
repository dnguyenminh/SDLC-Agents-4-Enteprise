/**
 * SA4E-422 Wave 7B — Real subword tokenizer + real TCP loopback HTTP `/tokenize`
 * integration verification (zero mocked fetch on the loopback test).
 */
import * as http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { countWithTiktoken, getLocalTokenizerBackend, isTiktokenAvailable, selectTiktokenEncoding } from '../tiktoken-counter';
import { countTokensForProvider, measureStaticTokensForProvider, selectTokenCounter, TiktokenTokenCounter } from '../token-counter';
import { estimateTokenCount, estimateWireTokens } from '../prompt-compressor';
import { buildSessionToolLoadout } from '../tool-loadout';
import { estimateToolSchemaTokens, type LoadoutTool } from '../tool-schema-tokens';

interface RecordedRequest { method: string; url: string; body: Record<string, unknown>; }

const activeServers: http.Server[] = [];

afterEach(async () => {
  for (const srv of activeServers.splice(0)) {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

function startTokenizeServer(
  tokenCount: number,
  recorded: RecordedRequest[],
): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => { raw += String(chunk); });
      req.on('end', () => {
        const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        recorded.push({ method: req.method ?? '', url: req.url ?? '', body });
        if (req.method === 'POST' && req.url === '/tokenize') {
          const tokens = Array.from({ length: tokenCount }, (_, i) => i + 100);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ tokens }));
          return;
        }
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'not found' }));
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      activeServers.push(server);
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}/v1` });
    });
  });
}

const hasLocalTokenizer = isTiktokenAvailable();

describe('SA4E-422 Wave 7B — Real local subword tokenizer (tiktoken-counter)', () => {
  it.skipIf(!hasLocalTokenizer)('loads a real subword tokenizer backend and produces deterministic counts distinct from chars/3 & chars/4', () => {
    expect(isTiktokenAvailable()).toBe(true);
    expect(['js-tiktoken', 'hf-tokenizers']).toContain(getLocalTokenizerBackend());
    expect(countWithTiktoken('')).toBe(0);

    const jsonSample = JSON.stringify({
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'number' }, filters: { type: 'array' } },
      required: ['query'],
    });
    const codeSample = 'export async function fetchSymbols(id: string): Promise<number[]> { return [1, 2, 3]; }';
    const viSample = 'Xin chào Việt Nam, hệ thống kiểm thử tự động đếm token chính xác!';

    expect(countWithTiktoken(jsonSample)).toBe(countWithTiktoken(jsonSample));
    expect(countWithTiktoken(codeSample)).toBeGreaterThan(0);
    expect(countWithTiktoken(viSample)).toBeGreaterThan(0);
    // Dense JSON tokenizes into significantly more subwords than naive chars/3 or chars/4.
    expect(countWithTiktoken(jsonSample)).not.toBe(estimateTokenCount(jsonSample));
    expect(countWithTiktoken(jsonSample)).not.toBe(estimateWireTokens(jsonSample));
  });

  it('selects o200k_base for GPT-4o/o1/o3/GPT-5 and cl100k_base for other models', () => {
    expect(selectTiktokenEncoding('gpt-4o-mini')).toBe('o200k_base');
    expect(selectTiktokenEncoding('gpt-5')).toBe('o200k_base');
    expect(selectTiktokenEncoding('o3-mini')).toBe('o200k_base');
    expect(selectTiktokenEncoding('claude-sonnet-4-6')).toBe('cl100k_base');
    expect(selectTiktokenEncoding('qwen-text')).toBe('cl100k_base');
    expect(selectTiktokenEncoding(undefined)).toBe('cl100k_base');
  });
});

describe('SA4E-422 Wave 7B — Real TCP loopback HTTP /tokenize + real local fallback', () => {
  const files = [{ content: '{"schema":{"type":"object","properties":{"path":{"type":"string"}}}}' }];
  const prompt = 'Refactor AuthService.login() and preserve retry semantics.';
  const combined = `${files[0].content}\n${prompt}`;

  it.skipIf(!hasLocalTokenizer)('calls real HTTP POST /tokenize over 127.0.0.1 loopback and falls back to real local tokenizer when server stops', async () => {
    const recorded: RecordedRequest[] = [];
    const { server, baseUrl } = await startTokenizeServer(77, recorded);

    const liveCount = await measureStaticTokensForProvider(
      { providerId: 'lmstudio', baseUrl, modelId: 'qwen-text' },
      files,
      prompt,
    );
    expect(liveCount).toBe(77);
    expect(recorded).toHaveLength(1);
    expect(recorded[0].method).toBe('POST');
    expect(recorded[0].url).toBe('/tokenize');
    expect(recorded[0].body).toEqual({ content: combined, model: 'qwen-text' });

    // Shut down the loopback server; measureStaticTokensForProvider must fall back
    // to the real local subword tokenizer (NOT coarse chars/3 estimate).
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const idx = activeServers.indexOf(server);
    if (idx >= 0) activeServers.splice(idx, 1);

    const fallbackCount = await measureStaticTokensForProvider(
      { providerId: 'lmstudio', baseUrl, modelId: 'qwen-text' },
      files,
      prompt,
    );
    const expectedReal = countWithTiktoken(combined, 'qwen-text');
    expect(fallbackCount).toBe(expectedReal);
    expect(fallbackCount).not.toBe(estimateWireTokens(combined));
  });

  it.skipIf(!hasLocalTokenizer)('hosted providers use real local tokenizer directly with zero outbound HTTP calls', async () => {
    const recorded: RecordedRequest[] = [];
    const { baseUrl } = await startTokenizeServer(999, recorded);

    expect(selectTokenCounter({ providerId: 'openai', baseUrl, modelId: 'gpt-4o' })).toBeInstanceOf(
      TiktokenTokenCounter,
    );
    const hostedCount = await measureStaticTokensForProvider(
      { providerId: 'openai', baseUrl, modelId: 'gpt-4o' },
      files,
      prompt,
    );
    expect(hostedCount).toBe(countWithTiktoken(combined, 'gpt-4o'));
    expect(recorded).toHaveLength(0);

    const direct = await countTokensForProvider({ providerId: 'anthropic', baseUrl }, combined);
    expect(direct).toBe(countWithTiktoken(combined));
    expect(recorded).toHaveLength(0);
  });

  it.skipIf(!hasLocalTokenizer)('tool-loadout measures tool schemas with the real local tokenizer instead of chars/4', () => {
    const tools: LoadoutTool[] = [
      {
        name: 'code_search',
        description: 'Hybrid BM25+vector search',
        schema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' } } },
      },
    ];
    const serialized = `${tools[0].name}\n${tools[0].description}\n${JSON.stringify(tools[0].schema)}`;
    const expected = countWithTiktoken(serialized);
    expect(estimateToolSchemaTokens(tools[0])).toBe(expected);
    expect(expected).not.toBe(estimateTokenCount(serialized));

    const loadout = buildSessionToolLoadout({
      role: 'DEV',
      coreTools: [{ name: 'read', schemaTokens: 0 }],
      discoveryTools: [{ name: 'find_tools', schemaTokens: 0 }],
      mcpTools: tools,
    });
    expect(loadout.schemaTokens).toBe(expected);
  });
});
