/**
 * A1 — ENOENT feedback for `read`: appends the REAL listing of the nearest
 * existing parent directory and forces `ls` after 2 consecutive misses in the
 * same directory. Used by the tool-feedback extension.
 *
 * SA4E-445 A5 — the guard also covers `read_code_block` (the worker tool that
 * reads a file:line range): it reports a missing file as a NORMAL result, so
 * the miss was invisible and the worker guessed the same path forever.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { debugLog } from '../../debug-logger';
import { formatListing, listNearestExistingDir } from '../parent-dir-listing.js';
import { suggestExistingPaths } from '../path-suggestion.js';
import { directoryKey, dirKeyOfDir, EnoentDirectoryTracker, ENOENT_LS_FORCE_AFTER } from './enoent-directory-tracker.js';
import { formatDenial } from './denial-message.js';
import {
  LsInputSchema, ReadCodeBlockInputSchema, ReadInputSchema,
  type FeedbackBlock, type FeedbackCallEvent, type FeedbackResultEvent, type FeedbackResultPatch,
} from './models/tool-feedback.js';

/**
 * SA4E-445 A5 — the ENOENT markers.
 *
 * `read_code_block` reports a missing file as a NORMAL result whose text is
 * `{"status":"error","code":"FILE_NOT_FOUND","message":"ENOENT: …"}` — the
 * event carries NO `isError` flag, so the guard never saw the miss.
 *
 * SA4E-445 U4 (UAT 2026-11-28): the marker was scanned over the WHOLE result
 * text even on a SUCCESSFUL `read`. Eight reads of real files that CONTAIN
 * the literal string `ENOENT` (fs-patch-io.ts, patch-protocol.ts) were
 * recorded as misses — a success turned into `status=failed` and the 3rd read
 * in that directory was blocked. A result is an ENOENT failure only when the
 * tool flagged the error, or when the text IS the JSON error envelope.
 */
const ENOENT_ERROR_RE = /\bENOENT\b|no such file/i;
const JSON_FILE_NOT_FOUND_RE = /^\s*\{"status"\s*:\s*"error"[\s\S]{0,160}"code"\s*:\s*"FILE_NOT_FOUND"/i;

/** True when a tool result really is an ENOENT failure (never a file's content). */
export function isEnoentResult(e: FeedbackResultEvent, text: string): boolean {
  if (e.isError) return ENOENT_ERROR_RE.test(text);
  return JSON_FILE_NOT_FOUND_RE.test(text);
}

/** Joins all text parts of a tool result. */
export function eventText(e: FeedbackResultEvent): string {
  return e.content.map((c) => (typeof c.text === 'string' ? c.text : '')).join('\n');
}

/** Stateful ENOENT feedback for one session turn. */
export class EnoentFeedback {
  private readonly tracker = new EnoentDirectoryTracker();
  /** SA4E-445 W6: absolute paths that returned FILE_NOT_FOUND this session. */
  private readonly missedFiles = new Set<string>();

  constructor(private readonly workspaceRoot: string) {}

  /** New turn. */
  reset(): void {
    this.tracker.reset();
    // SA4E-445 W6: keep missedFiles across turns (only clear if file now exists).
    for (const f of this.missedFiles) {
      if (fs.existsSync(f)) this.missedFiles.delete(f);
    }
  }

  /** `tool_call` handler for `read`: blocks a 3rd guess in a directory that already missed twice, unless the target file actually exists on disk (e.g. copied from `[REAL LISTING]`). */
  guardRead(e: FeedbackCallEvent): FeedbackBlock | undefined {
    const abs = this.absOf(e.input);
    if (!abs || fs.existsSync(abs)) return undefined;
    // SA4E-445 W6: block any file that already failed with FILE_NOT_FOUND.
    // Contract B: 3-part denial. The `ALREADY_MISSING` / `FILE_NOT_FOUND`
    // markers are load-bearing — the failure classifier scans for them.
    const fileKey = path.resolve(abs).toLowerCase();
    if (this.missedFiles.has(fileKey)) {
      const listing = formatListing(listNearestExistingDir(this.workspaceRoot, abs));
      return {
        block: true,
        reason: formatDenial({
          what: `ALREADY_MISSING: "${abs}" already failed with FILE_NOT_FOUND earlier in this session`,
          why: 'the file does not exist — reading it again will fail again',
          nextStep: `do NOT read or cite this path again — pick an exact existing file from ${listing}`,
        }),
      };
    }
    const dir = path.dirname(abs);
    if (!this.tracker.mustListFirst(dirKeyOfDir(dir))) return undefined;
    // Contract B: 3-part denial. `ENOENT` + `Run ls on` are load-bearing
    // (the failure classifier's BLOCKED_LS_FIRST check scans for both).
    return {
      block: true,
      reason: formatDenial({
        what: `${ENOENT_LS_FORCE_AFTER} reads in ${dir} failed with ENOENT`,
        why: 'the directory has never been listed this session — further blind guesses keep missing',
        nextStep: `Run ls on ${dir} first, then read an exact name from the listing.`,
      }),
    };
  }

  /**
   * `tool_result` handler for `read` / `read_code_block`: hint on ENOENT,
   * resets on success.
   *
   * SA4E-445 A5: a miss is a miss even when the tool reports it WITHOUT
   * `isError` (`read_code_block` → FILE_NOT_FOUND). The result may already
   * carry its own `[REAL LISTING …]` block — the miss is still recorded so
   * the 3rd guess in that directory is blocked.
   */
  afterRead(e: FeedbackResultEvent): FeedbackResultPatch | undefined {
    const abs = this.absOf(e.input);
    if (!abs) return undefined;
    const text = eventText(e);
    const isEnoent = isEnoentResult(e, text);
    if (!e.isError && !isEnoent) { this.tracker.recordHit(directoryKey(abs)); return undefined; }
    if (!isEnoent) return undefined;
    // SA4E-445 W6: remember this file path so guardRead can block re-reads.
    this.missedFiles.add(path.resolve(abs).toLowerCase());
    this.tracker.recordMiss(directoryKey(abs));
    // SA4E-445 U4/S3: `read_code_block` already appended its own
    // `[REAL LISTING]` — do not duplicate it, but DO flag the result as an
    // error so telemetry records `failed` instead of `completed`.
    if (text.includes('[REAL LISTING')) {
      return e.isError ? undefined : { content: this.original(e), isError: true };
    }
    return { content: [...this.original(e), { type: 'text', text: this.hintFor(abs) }], isError: true };
  }

  /** `tool_result` handler for `ls`: a successful listing clears the directory. */
  afterLs(e: FeedbackResultEvent): void {
    if (e.isError) return;
    const parsed = LsInputSchema.safeParse(e.input);
    if (!parsed.success) { debugLog('[tool-feedback] unparsable ls input; passthrough'); return; }
    this.tracker.recordLs(dirKeyOfDir(path.resolve(this.workspaceRoot, parsed.data.path ?? '.')));
  }

  private original(e: FeedbackResultEvent): Array<{ type: 'text'; text: string }> {
    return e.content.filter((c) => c.type === 'text').map((c) => ({ type: 'text' as const, text: c.text ?? '' }));
  }

  /**
   * The absolute path of a read-like input.
   *
   * SA4E-445 A5: `read` uses `path`, `read_code_block` uses `file_path`.
   */
  private absOf(input: Record<string, unknown>): string | undefined {
    const parsedRead = ReadInputSchema.safeParse(input);
    if (parsedRead.success) return path.resolve(this.workspaceRoot, parsedRead.data.path);
    const parsedBlock = ReadCodeBlockInputSchema.safeParse(input);
    if (parsedBlock.success) return path.resolve(this.workspaceRoot, parsedBlock.data.file_path);
    debugLog('[tool-feedback] unparsable read input; passthrough');
    return undefined;
  }

  private hintFor(abs: string): string {
    const listing = formatListing(listNearestExistingDir(this.workspaceRoot, abs));
    const similar = suggestExistingPaths(this.workspaceRoot, abs);
    const didYouMean = similar.length > 0 ? ` Did-you-mean: ${similar.join(', ')}.` : '';
    return `\n\n[HINT] File does not exist. ${listing}${didYouMean} Copy an exact name from the listing; never guess.`;
  }
}
