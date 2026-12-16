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
  const violations: BacklogThresholds['violations'] = [];
  const pending = Object.values(queue.pendingByType).reduce((sum, value) => sum + value, 0);
  if (pending > BACKLOG_THRESHOLDS.pendingMax) {
    violations.push({ metric: 'queue.pending', actual: pending, threshold: BACKLOG_THRESHOLDS.pendingMax });
  }
  if (queue.failedNonTerminal > BACKLOG_THRESHOLDS.failedNonTerminalMax) {
    violations.push({
      metric: 'queue.failedNonTerminal', actual: queue.failedNonTerminal,
      threshold: BACKLOG_THRESHOLDS.failedNonTerminalMax,
    });
  }
  if (queue.contextOverflow > BACKLOG_THRESHOLDS.contextOverflowMax) {
    violations.push({
      metric: 'queue.contextOverflow', actual: queue.contextOverflow,
      threshold: BACKLOG_THRESHOLDS.contextOverflowMax,
    });
  }
  if (queue.duplicateLiveTasks > BACKLOG_THRESHOLDS.duplicateLiveTasksMax) {
    violations.push({
      metric: 'queue.duplicateLiveTasks', actual: queue.duplicateLiveTasks,
      threshold: BACKLOG_THRESHOLDS.duplicateLiveTasksMax,
    });
  }
  return { ...BACKLOG_THRESHOLDS, passed: violations.length === 0, violations };
}
