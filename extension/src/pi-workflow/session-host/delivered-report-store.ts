/**
 * SA4E-445 UAT follow-up (Lane B) — the DELIVERED report artifact.
 *
 * The Round-0 meter must be able to PROVE that the user received a report.
 * The host therefore writes the exact text it delivered next to the session's
 * evidence (`.pi/sessions/<tabId>/delivered-report.json`).
 *
 * CONTRACT (shared with Lane A — the file name and the shape MUST NOT change):
 *   { "deliveredAt": "<ISO-8601 UTC, millisecond precision>",
 *     "source": "<free text — which host path delivered the report>",
 *     "report": "<the exact text delivered to the user>" }
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';

/** The file name of the delivered-report artifact (the shared contract). */
export const DELIVERED_REPORT_FILE = 'delivered-report.json';

/** The default source label of a delivered report (the fallback coordinator). */
export const DELIVERED_REPORT_SOURCE = 'fallback-coordinator-report';

/** The shape of the delivered-report artifact (every field is optional on read). */
export interface DeliveredReport {
  /** ISO-8601 UTC timestamp (millisecond precision) of the delivery. */
  deliveredAt?: string;
  /** Free-form source label (which host path delivered the report). */
  source?: string;
  /** The exact text delivered to the user. */
  report?: string;
}

/** Absolute path of the delivered-report artifact of one session. */
export function deliveredReportPath(workspaceRoot: string, tabId: string): string {
  return path.join(workspaceRoot, '.code-intel', 'sessions', tabId, DELIVERED_REPORT_FILE);
}

/** Write the delivered report (UTF-8, NO BOM). Fail-open: undefined on error. */
export function writeDeliveredReport(
  workspaceRoot: string,
  tabId: string,
  report: string,
  source: string = DELIVERED_REPORT_SOURCE,
): string | undefined {
  if (!workspaceRoot || !tabId) return undefined;
  try {
    const file = deliveredReportPath(workspaceRoot, tabId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const payload = { deliveredAt: new Date().toISOString(), source, report };
    fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
    return file;
  } catch (err) {
    logger.warn('[DeliveredReportStore] the delivered report could not be written', {
      tabId, error: String(err),
    });
    return undefined;
  }
}

/** Read the delivered report of one session (null when absent or corrupt). */
export function readDeliveredReport(workspaceRoot: string, tabId: string): DeliveredReport | null {
  if (!workspaceRoot || !tabId) return null;
  try {
    const file = deliveredReportPath(workspaceRoot, tabId);
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as DeliveredReport | null;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch (err) {
    logger.warn('[DeliveredReportStore] the delivered report could not be read', {
      tabId, error: String(err),
    });
    return null;
  }
}

/**
 * Persist the delivered report of a session (the call sites have optional ids).
 *
 * @returns The written path, or undefined when there was nothing to write.
 */
export function persistDeliveredReport(
  workspaceRoot: string | undefined,
  tabId: string | undefined,
  report: string,
  source: string = DELIVERED_REPORT_SOURCE,
): string | undefined {
  if (!workspaceRoot || !tabId) return undefined;
  return writeDeliveredReport(workspaceRoot, tabId, report, source);
}
