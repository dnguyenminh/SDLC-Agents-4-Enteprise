/**
 * SA4E-445 U6 — the cited files that do NOT exist on disk.
 *
 * UAT 2026-11-28 (msg[233]): the final report tagged two fabricated citations
 * `CÓ THẬT` — `backend/src/modules/code-intel/rag.ts:389` and
 * `extension/src/webview/OpenEditor.tsx:87`. Neither file exists (the real
 * ones are `backend/src/routes/rag.ts` and `e2e/src/screenplay/tasks/…`).
 *
 * The block verifier only checked the marker line, so the finding lines under
 * a sub-heading were never checked. This module checks the CITATION LINES
 * directly, using the shared path resolver of the verifier.
 */
import { fileExists } from './finding-verify-scan.js';

/** Repo-relative FILE paths — must end with a known source/config extension, never a directory. */
const REPO_FILE_PATH_RE =
  /\b(?:backend|extension|e2e|documents|scripts|src)\/[A-Za-z0-9_.\-/]+\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh|css|scss|html|svelte|vue)\b/g;

/** Trailing punctuation that belongs to the sentence, not to the path. */
const TRAILING_PUNCT = /[.,;:!?)'"`]+$/;

/** Every repo-relative FILE path cited on one line (existing or not). */
export function repoFilesOf(line: string): string[] {
  const out = new Set<string>();
  for (const m of line.matchAll(REPO_FILE_PATH_RE)) {
    const cleaned = m[0].replace(TRAILING_PUNCT, '');
    // SA4E-445 AA7: an ELIDED path (`backend/src/.../jwt.ts`) is NOT a file
    // citation — it must never be reported as a missing file (the sanitizer
    // removed a whole "Recommended next action" section because of it).
    if (cleaned.includes('...') || cleaned.includes('…')) continue;
    out.add(cleaned);
  }
  return [...out];
}

/** The cited repo FILES of one line that do NOT exist under `root`. */
export function missingRepoFiles(line: string, root: string): string[] {
  return repoFilesOf(line).filter((rel) => !fileExists(root, rel));
}

/** The system note attached AT the citation line whose file does not exist. */
export function missingFileNote(files: readonly string[]): string {
  // SA4E-445 X7: make the label unambiguous — a missing file is a FALSE worker
  // claim (REFUTE/DROP), never a "missing-file bug" in the codebase.
  return files.map((f) => `[SYSTEM-CHECK UNVERIFIED — file not found: ${f}] (FALSE worker claim — REFUTE/DROP, NOT a missing-file bug)`).join(' ');
}
