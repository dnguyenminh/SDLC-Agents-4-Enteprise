/**
 * SA4E-481: Standalone CLI wrapper to run the ephemeral SQLite Hono server for Playwright.
 * Prints JSON `{ baseUrl, ownerToken, otherToken, adminToken }` on stdout once listening.
 */
import { signTestJwt, startEphemeralServer } from './sa4e-481-ephemeral-server.js';

async function seedDefaultData(env: Awaited<ReturnType<typeof startEphemeralServer>>): Promise<void> {
  await env.seedEntry({ refName: 'SA4E-481', scope: 'WORKSPACE', source: 'docs/a.md', content: 'ws entry 1', userId: 'owner-1' });
  await env.seedEntry({ refName: 'SA4E-481', scope: 'WORKSPACE', source: null, content: 'scratch entry', userId: 'owner-1' });
  await env.seedEntry({ refName: 'SA4E-481', scope: 'PROJECT', source: 'docs/b.md', content: 'proj entry', userId: 'owner-1' });
  await env.seedEntry({ refName: 'feat/archived', scope: 'WORKSPACE', source: 'docs/old.md', content: 'archived', userId: 'owner-1', archived: 1 });
  await env.seedEntry({ refName: null, scope: 'USER', source: 'notes/p.md', content: 'personal note', userId: 'owner-1' });
  await env.seedSnapshots('sa4e', 'SA4E-481');
}

async function main(): Promise<void> {
  const env = await startEphemeralServer();
  await seedDefaultData(env);
  const tokens = {
    ownerToken: signTestJwt({ sub: 'owner-1', pid: 'sa4e', permissions: [] }),
    otherToken: signTestJwt({ sub: 'other-2', pid: 'sa4e', permissions: [] }),
    adminToken: signTestJwt({ sub: 'admin-1', pid: 'sa4e', permissions: ['KB_MANAGE'] }),
  };
  process.stdout.write(`READY:${JSON.stringify({ baseUrl: env.baseUrl, ...tokens })}\n`);
  const stop = async () => { await env.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  process.stderr.write(String(err) + '\n');
  process.exit(1);
});
