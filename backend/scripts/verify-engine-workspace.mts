/** SA4E-445 — verify the engine source loader resolves backend/ paths. */
import { getEngineWorkspacePath } from '../src/config/index.js';
import { createWorkspaceSourceLoader } from '../src/engine/agent-tools/workspace-source-loader.js';

const ws = getEngineWorkspacePath();
console.log('engine workspace:', ws);

const load = createWorkspaceSourceLoader(ws);
for (const rel of ['backend/src/shared/path-safety.ts', 'extension/src/pi-workflow/session-host/loadout.ts']) {
  try {
    const content = await load(rel);
    console.log(`OK ${rel} (${content.length} chars)`);
  } catch (err) {
    console.error(`FAIL ${rel}: ${(err as Error).message}`);
  }
}