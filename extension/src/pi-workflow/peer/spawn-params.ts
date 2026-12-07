/**
 * SA4E-445 — the JSON schemas of the peer spawn tools.
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget.
 * The schemas are UNCHANGED — they are a move (the tool contract is stable).
 */
import { Type } from 'typebox';

export const SpawnTabParams = Type.Object({
  role: Type.String({ description: "Target agent role (e.g. 'dev-agent', 'qa-agent', 'sa-agent', 'ba-agent')." }),
  title: Type.Optional(Type.String({ description: 'Display title for the spawned tab.' })),
  task: Type.Optional(Type.String({ description: 'Initial task message to execute in the new tab.' })),
  model: Type.Optional(Type.String({ description: 'Model override for the spawned tab.' })),
  requiredCapability: Type.Optional(
    Type.String({
      enum: ['vision', 'code', 'reasoning', 'fast', 'audio', 'default'],
      description: "Required model capability ('vision' | 'code' | 'reasoning' | 'fast' | 'audio' | 'default').",
    })
  ),
  async: Type.Optional(Type.Boolean({ description: 'true = async (returns taskId), false = blocking (waits for reply).' })),
  headless: Type.Optional(Type.Boolean({ description: 'true = headless worker (hidden from tab bar), false = standard visible tab.' })),
  // SA4E-445 fix #7: the ownership scope. At most ONE live worker may own a
  // scope — a second claim is refused (duplicate-prevention).
  scope: Type.Optional(Type.String({ description: 'Ownership scope of this worker (e.g. "backend/src"). A scope has at most ONE live owner.' })),
  // SA4E-445 fix #7: attempt number (1 = first run, 2 = recreate after death).
  attempt: Type.Optional(Type.Number({ description: 'Attempt number (1 = first run, 2 = recreate after a death). Default 1.' })),
  // SA4E-445 P2 (§11.9): review workers must be READ-ONLY — no write/edit/shell.
  readOnly: Type.Optional(Type.Boolean({ description: 'true = review worker WITHOUT write/edit/shell tools (read-only review).' })),
});

export const CloseTabParams = Type.Object({
  tabId: Type.String({ description: 'ID of the peer tab to close.' }),
});

/** The worker item of the parallel spawn schema. */
const ParallelWorkerItem = Type.Object({
  role: Type.String({ description: "Target agent role (e.g. 'dev-agent', 'qa-agent', 'sa-agent', 'ba-agent')." }),
  task: Type.String({ description: 'Task message for the worker.' }),
  title: Type.Optional(Type.String({ description: 'Display title for the worker tab.' })),
  headless: Type.Optional(Type.Boolean({ description: 'true = hidden background worker; default false (visible tab the user can inspect).' })),
  skipPersona: Type.Optional(Type.Boolean({ description: 'true = do NOT inject a coding persona (for review/analysis tasks).' })),
  isVerifier: Type.Optional(Type.Boolean({ description: 'true = verifier worker (lean host, no skeleton).' })),
  // SA4E-445 v2.6: delegation round, recorded with the worker's KB findings.
  round: Type.Optional(Type.Number({ description: 'Delegation round (1 = review, 2+ = retry/verify). Default 1.' })),
  // SA4E-445 fix #7: the ownership scope. At most ONE live worker may own
  // a scope — a second claim is refused (duplicate-prevention).
  scope: Type.Optional(Type.String({ description: 'Ownership scope of this worker (e.g. "backend/src"). A scope has at most ONE live owner.' })),
  // SA4E-445 fix #7: attempt number (1 = first run, 2 = recreate after death).
  attempt: Type.Optional(Type.Number({ description: 'Attempt number (1 = first run, 2 = recreate after a death). Default 1.' })),
  // SA4E-445 P2 (§11.9): review workers must be READ-ONLY — no write/edit/shell.
  readOnly: Type.Optional(Type.Boolean({ description: 'true = review worker WITHOUT write/edit/shell tools (read-only review).' })),
  timeoutMs: Type.Optional(Type.Number({ description: 'Per-worker timeout in milliseconds.' })),
  model: Type.Optional(Type.String({ description: 'Model override for the worker tab.' })),
  requiredCapability: Type.Optional(
    Type.String({
      enum: ['vision', 'code', 'reasoning', 'fast', 'audio', 'default'],
      description: "Required model capability ('vision' | 'code' | 'reasoning' | 'fast' | 'audio' | 'default').",
    })
  ),
});

export const SpawnParallelParams = Type.Object({
  workers: Type.Array(ParallelWorkerItem, { description: 'List of parallel workers to spawn and execute.' }),
  joinStrategy: Type.Optional(
    Type.Union([Type.Literal('allSettled'), Type.Literal('all')], {
      description: "Join strategy ('allSettled' or 'all', default 'allSettled').",
    })
  ),
  // SA4E-445 P3: SEQUENTIAL execution for DEPENDENT sub-tasks — worker N runs
  // only after worker N-1 finished (spawn → wait → spawn the dependent one).
  sequential: Type.Optional(
    Type.Boolean({
      description: 'true = run workers ONE AT A TIME in order (for dependent sub-tasks). Default false (bounded parallel).',
    })
  ),
  async: Type.Optional(
    Type.Boolean({
      description: 'true = fire-and-forget: return task IDs immediately; when all workers finish, ONE summary is sent to you automatically. Default false (blocking).',
    })
  ),
  // SA4E-445 fix #7: when the caller collects a late worker ITSELF (the
  // auto-delegation path), the background collector is suppressed to avoid a
  // duplicate KB store + a duplicate late-result notice.
  collectLate: Type.Optional(
    Type.Boolean({
      description: 'false = do NOT start the background late-result collector (the caller awaits the worker itself). Default true.',
    })
  ),
});
