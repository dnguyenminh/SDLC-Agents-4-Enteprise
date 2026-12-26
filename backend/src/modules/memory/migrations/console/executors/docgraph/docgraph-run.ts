/**
 * SA4E-471 / SA4E-479 — the body of `kb:docgraph:backfill` (moved out of the module-level code of
 * scripts/kb-doc-graph/backfill.mjs). Apply = migration 011 (idempotent) + backfill (idempotent);
 * plan writes nothing. Cooperative cancel between projects (the batch boundary).
 */
import type { DatabaseAdapter } from '../../../../../../database/adapters/DatabaseAdapter.js';
import { runDocGraphBackfill } from '../../../../doc-graph/DocGraphBackfill.js';
import { applyKbGraphMigration011 } from '../../../011-kb-graph-unique-index.js';

/** Parsed CLI flags. */
export interface DocGraphArgs { readonly mode: 'plan' | 'apply' | null; readonly out: string | null; readonly projectId?: string }

/** Parse `--plan | --apply`, `--out <file>`, `--project <id>`. */
export function parseDocGraphArgs(argv: readonly string[]): DocGraphArgs {
  const mode = argv.includes('--apply') ? 'apply' : argv.includes('--plan') ? 'plan' : null;
  const outIdx = argv.indexOf('--out');
  const project = argv.indexOf('--project');
  return { mode, out: outIdx >= 0 ? argv[outIdx + 1] : null, projectId: project >= 0 ? argv[project + 1] : undefined };
}

/** Input of one run. */
export interface DocGraphRunInput {
  readonly mode: 'plan' | 'apply';
  readonly projectId?: string;
  readonly signal?: AbortSignal;
  readonly onProject?: (done: number, total: number) => void;
}

/** Number of edges currently stored. */
export async function countEdges(db: DatabaseAdapter): Promise<number> {
  return Number((await db.getAsync<{ cnt: number | string }>('SELECT COUNT(*) AS cnt FROM knowledge_graph_edges'))?.cnt ?? 0);
}

/** Project ids to process (NULL project included), mirrors DocGraphBackfill.listProjects. */
async function projects(db: DatabaseAdapter, only: string | undefined): Promise<(string | null)[]> {
  if (only !== undefined) return [only];
  const rows = await db.allAsync<{ project_id: string | null }>('SELECT DISTINCT project_id FROM knowledge_entries WHERE archived = 0');
  return rows.map((r) => r.project_id);
}

/** Add one per-project report into the running totals. */
function merge(total: Record<string, any>, part: Record<string, any>): void {
  for (const key of ['entriesScanned', 'edgesFound', 'edgesNew', 'edgesInserted', 'durationMs']) total[key] = (total[key] ?? 0) + (part[key] ?? 0);
  for (const [k, v] of Object.entries(part.byStrategy ?? {})) total.byStrategy[k] = (total.byStrategy[k] ?? 0) + Number(v);
}

/** Backfill project by project so a cancel lands on a project boundary. */
async function backfillByProject(db: DatabaseAdapter, input: DocGraphRunInput): Promise<Record<string, any>> {
  const list = await projects(db, input.projectId);
  const total: Record<string, any> = { mode: input.mode, entriesScanned: 0, edgesFound: 0, edgesNew: 0, edgesInserted: 0, byStrategy: {}, durationMs: 0 };
  for (const [i, projectId] of list.entries()) {
    if (input.signal?.aborted) { total.cancelled = true; break; }
    merge(total, await runDocGraphBackfill(db, { mode: input.mode, projectId }) as unknown as Record<string, any>);
    input.onProject?.(i + 1, list.length);
  }
  return total;
}

/** Run the command; the report shape is the historical CLI output. */
export async function runDocGraphCommand(db: DatabaseAdapter, input: DocGraphRunInput, where: { database: string; schema: string }) {
  const migration = input.mode === 'apply' ? await applyKbGraphMigration011(db) : null;
  const report = input.signal || input.onProject
    ? await backfillByProject(db, input)
    : await runDocGraphBackfill(db, { mode: input.mode, projectId: input.projectId });
  return {
    database: where.database, schema: where.schema, migration011: migration, ...report,
    edgesInTable: await countEdges(db), at: new Date().toISOString(),
  };
}
