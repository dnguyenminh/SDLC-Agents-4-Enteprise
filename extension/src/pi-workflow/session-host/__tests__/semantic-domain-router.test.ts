import { describe, expect, it } from 'vitest';
import {
  classifyDomain,
  classifyIntent,
  filterLoadoutForIntent,
} from '../../../pi-agent/intent-loadout-router.js';
import {
  foldUnicode,
  scoreDomainsWithEmbedding,
} from '../../../pi-agent/semantic-domain-scorer.js';
import {
  buildDomainPrototypes,
  deriveAllowlistForDomain,
  getToolDomain,
} from '../tool-domain-registry.js';

const SCORE_CASES = [
  { query: 'Ingest tất cả tài liêu vào KB nhé', expected: 'kb' },
  { query: 'đẩy docs vô kho tri thức giúp mình', expected: 'kb' },
  { query: 'index giúp mấy file trong documents', expected: 'kb' },
  { query: 'nạp pdf vào knowledge base', expected: 'kb' },
  { query: 'sửa lỗi compile trong file auth.ts', expected: 'code' },
  { query: 'refactor controller', expected: 'code' },
  { query: 'xin chào', expected: 'general' },
] as const;

describe('Semantic Domain Router (zero-regex TF-IDF cosine)', () => {
  it('folds Vietnamese diacritics and Đ/đ consistently', () => {
    expect(foldUnicode('Đẩy tất cả tài liêu vào KB nhé')).toBe('day tat ca tai lieu vao kb nhe');
  });

  it('routes unseen VI/EN phrasings, typos, and greetings with clean margins', () => {
    const rows: string[] = [];
    for (const tc of SCORE_CASES) {
      const decision = classifyDomain(tc.query);
      const top1 = decision.ranked[0];
      const top2 = decision.ranked[1];
      rows.push(
        `${tc.query} | ${top1?.domain ?? '-'} (${(top1?.score ?? 0).toFixed(4)}) vs `
        + `${top2?.domain ?? '-'} (${(top2?.score ?? 0).toFixed(4)}) | `
        + `margin=${decision.margin.toFixed(3)} | selected=${decision.selected} (${decision.reason})`,
      );
      expect(decision.selected, rows[rows.length - 1]).toBe(tc.expected);
      if (tc.expected !== 'general') {
        expect(decision.margin).toBeGreaterThan(0);
        expect(top1.score).toBeGreaterThan(top2?.score ?? 0);
      }
    }
    console.log('\n[Semantic Domain Score Table]\n' + rows.join('\n') + '\n');
  });

  it('filters allowlist by registry metadata (not blocklists) for kb domain', () => {
    const full = [
      'kb_batch_index',
      'mem_search',
      'mem_ingest_file',
      'ls',
      'find_tools',
      'execute_dynamic_tool',
      'get_workspace_info',
      'read_code_block',
      'read_method',
      'sandbox_exec',
      'powershell',
      'bash',
      'peer_spawn_tab',
      'peer_list',
    ];
    expect(getToolDomain('kb_batch_index')).toBe('kb');
    expect(getToolDomain('get_workspace_info')).toBe('code');
    expect(getToolDomain('sandbox_exec')).toBe('shell');
    expect(getToolDomain('peer_spawn_tab')).toBe('peer');
    expect(getToolDomain('find_tools')).toBe('discovery');
    expect(getToolDomain('unknown_custom_tool')).toBe('general');

    const kb32k = filterLoadoutForIntent(full, 'kb', 32_768);
    expect(kb32k).toEqual([
      'kb_batch_index',
      'mem_search',
      'mem_ingest_file',
      'ls',
      'find_tools',
      'execute_dynamic_tool',
    ]);
    expect(kb32k).not.toContain('get_workspace_info');
    expect(kb32k).not.toContain('sandbox_exec');
    expect(kb32k).not.toContain('peer_spawn_tab');
    expect(kb32k).not.toContain('peer_list');

    // >32K keeps full loadout
    expect(filterLoadoutForIntent(full, 'kb', 65_536)).toEqual(full);
    // general keeps full loadout even <=32K
    expect(filterLoadoutForIntent(full, 'general', 32_768)).toEqual(full);
    // deriveAllowlistForDomain keeps discovery tools for code domain
    const codeTools = deriveAllowlistForDomain(full, 'code');
    expect(codeTools).toContain('get_workspace_info');
    expect(codeTools).toContain('find_tools');
    expect(codeTools).not.toContain('sandbox_exec');
    expect(codeTools).not.toContain('kb_batch_index');
  });

  it('incorporates live MCP tool descriptions when classifying', () => {
    const liveTools = [
      { name: 'kb_batch_index', description: 'Batch index obsidian vault markdown notes into knowledge base' },
    ];
    expect(classifyIntent('index obsidian vault notes', liveTools)).toBe('kb');
  });

  it('bounds async embedding scoring with timeout and fails open to lexical/general', async () => {
    const prototypes = buildDomainPrototypes();
    const slowEmbed = () => new Promise<number[]>((resolve) => setTimeout(() => resolve([1, 0]), 200));
    const timedOut = await scoreDomainsWithEmbedding('nạp pdf vào knowledge base', prototypes, slowEmbed, 20);
    expect(timedOut.reason).toContain('embed-fallback:embed-timeout');
    expect(timedOut.selected).toBe('kb');

    const failGreeting = await scoreDomainsWithEmbedding('xin chào', prototypes, async () => {
      throw new Error('provider-down');
    }, 50);
    expect(failGreeting.reason).toContain('embed-fallback:provider-down');
    expect(failGreeting.selected).toBe('general');
  });
});
