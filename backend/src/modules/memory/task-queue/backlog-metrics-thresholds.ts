/**
 * The backlog thresholds — the §8.5 verdict of SA4E-468.
 *
 * TDD §8.5 (the alert thresholds) + §11.2 (AC-B.12). The thresholds live in
 * their own module (the 200-line gate — BR-18) so the metric collector and
 * the CLI/HTTP consumers can never disagree about the verdict.
 */

/** The queue part of the §11.2 metric set (the subset the thresholds read). */
export interface BacklogThresholdInput {
  readonly pendingByType: Record<string, number>;
  readonly failedNonTerminal: number;
  readonly contextOverflow: number;
  readonly duplicateLiveTasks: number;
}

/** The §8.5 threshold verdict. */
export interface BacklogThresholds {
  pendingMax: number;
  failedNonTerminalMax: number;
  contextOverflowMax: number;
  duplicateLiveTasksMax: number;
  passed: boolean;
  violations: Array<{ metric: string; actual: number; threshold: number }>;
}

/** The §8.5 thresholds. */
export const BACKLOG_THRESHOLDS = {
  pendingMax: 100,
  failedNonTerminalMax: 0,
  contextOverflowMax: 0,
  duplicateLiveTasksMax: 0,
} as const;

/** Evaluate the §8.5 thresholds against a measured queue. */
export function evaluateThresholds(queue: BacklogThresholdInput): BacklogThresholds {
  const pending = Object.values(queue.pendingByType).reduce((sum, value) => sum + value, 0);
  const checks: ReadonlyArray<readonly [string, number, number]> = [
    ['queue.pending', pending, BACKLOG_THRESHOLDS.pendingMax],
    ['queue.failedNonTerminal', queue.failedNonTerminal, BACKLOG_THRESHOLDS.failedNonTerminalMax],
    ['queue.contextOverflow', queue.contextOverflow, BACKLOG_THRESHOLDS.contextOverflowMax],
    ['queue.duplicateLiveTasks', queue.duplicateLiveTasks, BACKLOG_THRESHOLDS.duplicateLiveTasksMax],
  ];
  const violations: BacklogThresholds['violations'] = checks
    .filter(([, actual, threshold]) => actual > threshold)
    .map(([metric, actual, threshold]) => ({ metric, actual, threshold }));
  return { ...BACKLOG_THRESHOLDS, passed: violations.length === 0, violations };
}
