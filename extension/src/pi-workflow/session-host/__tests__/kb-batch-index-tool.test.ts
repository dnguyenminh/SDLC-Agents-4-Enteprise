import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  collectKbDocItems,
  createKbDocIndexHandler,
  KB_DOC_INDEX_JOB_KIND,
} from '../../jobs/kb-doc-index-job.js';
import {
  listDurableJobs,
  pauseDurableJob,
  resetDurableJobRegistryForTests,
  resumeDurableJobBackground,
  startDurableJobBackground,
} from '../../jobs/durable-job-registry.js';
import { createKbBatchIndexTool, KB_BATCH_INDEX_TOOL_NAME, resolveKbDocIngestFn } from '../kb-batch-index-tool.js';
import { isAllowedInReadOnlyMode } from '../tool-capability-registry.js';
import {
  getLocalDiscoverableTool,
  mergeLocalToolsIntoFindResult,
  searchLocalDiscoverableTools,
} from '../../../pi-agent/extensions/local-discovery-tools.js';
import { HOST_OWNED_WORKER_TOOLS } from '../create-host-assembly.js';

describe('kb_batch_index & durable-job wiring', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-kbbatch-'));
    fs.mkdirSync(path.join(root, 'documents', 'T-1'), { recursive: true });
    fs.writeFileSync(path.join(root, 'documents', 'T-1', 'a.md'), '# A');
    fs.writeFileSync(path.join(root, 'documents', 'T-1', 'b.md'), '# B');
    fs.writeFileSync(path.join(root, 'documents', 'T-1', 'c.txt'), 'C');
    fs.writeFileSync(path.join(root, 'documents', 'T-1', 'ignore.bin'), 'bin');
  });

  afterEach(() => {
    resetDurableJobRegistryForTests();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('collects only allowed doc extensions inside workspaceRoot', () => {
    const items = collectKbDocItems(root, 'documents', 'REQUIREMENT');
    expect(items.map((i) => i.relPath)).toEqual([
      'documents/T-1/a.md',
      'documents/T-1/b.md',
      'documents/T-1/c.txt',
    ]);
    expect(() => collectKbDocItems(root, '../outside')).toThrow(/escapes workspace root/i);
  });

  it('kb_batch_index is fail-closed (not allowed in read-only mode)', () => {
    expect(isAllowedInReadOnlyMode(KB_BATCH_INDEX_TOOL_NAME)).toBe(false);
  });

  it('starts, pauses mid-batch, and resumes strictly at cursor without re-indexing finished items', async () => {
    const seen: string[] = [];
    let shouldPause = true;
    const jobId = 'kb-test-1';

    const handler = createKbDocIndexHandler(root, async (absPath) => {
      const name = path.basename(absPath);
      seen.push(name);
      if (shouldPause && name === 'a.md') {
        pauseDurableJob(root, jobId);
      }
      return 'succeeded';
    });

    const waitForStatus = async (want: string) => {
      for (let i = 0; i < 60; i++) {
        const cur = await listDurableJobs(root);
        if (cur[0]?.status === want) return cur;
        await new Promise((r) => setTimeout(r, 25));
      }
      return listDurableJobs(root);
    };

    const items = collectKbDocItems(root, 'documents', 'REQUIREMENT');
    await startDurableJobBackground(root, { id: jobId, kind: KB_DOC_INDEX_JOB_KIND, items }, handler);
    let jobs = await waitForStatus('paused');
    expect(jobs).toHaveLength(1);
    expect(jobs[0].status).toBe('paused');
    expect(jobs[0].cursor).toBe(1);
    expect(seen).toEqual(['a.md']);

    shouldPause = false;
    await resumeDurableJobBackground(root, jobId, handler);
    jobs = await waitForStatus('completed');
    expect(jobs[0].status).toBe('completed');
    expect(jobs[0].cursor).toBe(3);
    expect(seen).toEqual(['a.md', 'b.md', 'c.txt']);
  });

  it('exposes kb_batch_index tool status action cleanly and registers it for find_tools', async () => {
    const tool = createKbBatchIndexTool(root, async () => 'succeeded');
    expect(HOST_OWNED_WORKER_TOOLS).toContain(KB_BATCH_INDEX_TOOL_NAME);
    expect(getLocalDiscoverableTool(KB_BATCH_INDEX_TOOL_NAME)).toBeDefined();
    expect(searchLocalDiscoverableTools('batch index documents').map((t) => t.name)).toContain(KB_BATCH_INDEX_TOOL_NAME);
    const merged = mergeLocalToolsIntoFindResult('index documents', { tools: [{ name: 'mem_search' }] }) as { tools: Array<{ name: string }> };
    expect(merged.tools.map((t) => t.name)).toEqual([KB_BATCH_INDEX_TOOL_NAME, 'mem_search']);
    const mergedStr = mergeLocalToolsIntoFindResult('index documents', JSON.stringify({ tools: [{ name: 'mem_search' }] })) as string;
    expect(JSON.parse(mergedStr).tools.map((t: { name: string }) => t.name)).toEqual([KB_BATCH_INDEX_TOOL_NAME, 'mem_search']);
    const res = await tool.execute('call-1', { action: 'status' }, undefined as any, undefined as any, undefined as any);
    const text = (res.content[0] as { text: string }).text;
    expect(text).toContain('STATUS:');
    expect(text).toContain('INTERPRETATION:');
    expect(text).toContain('ERRORS:');
    expect(text).toContain('NEXT_ACTION:');
    const xmlBad = await tool.execute('call-2', { action: 'status', doc_type: 'REQUIREMENT</function>' }, undefined as any, undefined as any, undefined as any);
    expect(xmlBad.isError).toBe(true);
    expect((xmlBad.content[0] as { text: string }).text).toContain('leaked XML tool tag');
  });

  it('sends content_base64 and rejects wrapped MCP envelope soft-errors', async () => {
    const fileA = path.join(root, 'documents', 'T-1', 'a.md');
    let capturedArgs: Record<string, unknown> | undefined;
    const ingestOk = resolveKbDocIngestFn([{
      name: 'mem_ingest_file',
      execute: async (_id: string, args: Record<string, unknown>) => {
        capturedArgs = args;
        return { content: [{ type: 'text', text: JSON.stringify({ status: 'ingested', entries: 1 }) }], details: { success: true } };
      },
    } as any]);
    await expect(ingestOk(fileA, 'REQUIREMENT', new AbortController().signal)).resolves.toBe('succeeded');
    expect(Buffer.from(String(capturedArgs?.content_base64 ?? ''), 'base64').toString('utf-8')).toBe('# A');

    const ingestFail = resolveKbDocIngestFn([{
      name: 'execute_dynamic_tool',
      execute: async () => ({
        content: [{
          type: 'text',
          text: JSON.stringify({
            content: [{ type: 'text', text: 'Error: PATH_REJECTED_OUTSIDE_ALLOWLIST: outside workspace' }],
            isError: false,
          }),
        }],
        details: { success: true },
      }),
    } as any]);
    await expect(ingestFail(fileA, 'REQUIREMENT', new AbortController().signal)).rejects.toThrow(/PATH_REJECTED_OUTSIDE_ALLOWLIST/);
  });
});
