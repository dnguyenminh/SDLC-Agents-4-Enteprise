/**
 * SA4E-445 fix #9 — the shared fixtures of the worker-budget suites (the time
 * budget, the file budget and the finding budget).
 *
 * (Split out of `worker-budget-enforcement.test.ts` — the file grew past the
 * 200-line repo standard; the doubles live here, exactly like the other
 * `sa4e-445-*-helpers.ts` modules.)
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { vi } from 'vitest';
import { runWorkerWorkLoop } from '../../worker-work-loop.js';

/** The temp workspace of the worker-budget suites. */
export const WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-worker-budget-'));

/** A tool call of the worker trace. */
export const tool = (file: string) => ({ name: 'read', arguments: { path: file } });

/** The host seam of the worker loop. */
export const hostOf = (promptTurn: ReturnType<typeof vi.fn>) =>
  ({ promptTurn }) as unknown as Parameters<typeof runWorkerWorkLoop>[0];
