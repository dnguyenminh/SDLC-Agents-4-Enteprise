/**
 * Shared fixtures for backend-local-tools tests (SA4E-356).
 * Extracted from backend-local-tools.test.ts so each test file stays ≤200 lines.
 */
import * as fs from 'fs';
import * as path from 'path';

/** The extension root (the vitest cwd = the mocked workspace root). */
const EXT_ROOT = path.resolve(__dirname, '..', '..');

/**
 * The temp root of the backend-local-tools tests.
 *
 * SA4E-445 vá 4 (P2 #3 — follow-up): the dir used to live INSIDE the source
 * tree (`extension/src/__tests__/.tmp-local-tools`) ⇒ every test run wrote
 * `.md`/`.txt`/`.bin` files into `extension/src/`, and the files whose cleanup
 * path is skipped (the symlink case returns early) LEAKED them into the repo —
 * the 3 rác files came back on every full `vitest` run.
 *
 * The root cause is the LOCATION + the missing cleanup, so the fix is both:
 *   - the dir now lives in the EXTENSION ROOT (inside the workspace, because
 *     the PathResolver only resolves paths INSIDE the workspace) but OUTSIDE
 *     `src/` ⇒ the source tree stays clean;
 *   - the name carries the pid ⇒ parallel vitest workers never share a root;
 *   - `cleanTmpDir()` removes it (every suite that uses it calls it).
 */
export const TMP_DIR = path.join(EXT_ROOT, `.tmp-local-tools-${process.pid}`);

/** Create the temp root (idempotent). */
export function ensureTmpDir(): void {
  if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true });
}

/** Remove the temp root (idempotent) — the cleanup of the suites that use it. */
export function cleanTmpDir(): void {
  if (fs.existsSync(TMP_DIR)) fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

/** The three tool schemas seeded into Base64ProxyService.detectFromToolList. */
export const BASE64_DETECT_TOOLS = [
  {
    name: 'drawio_export_png',
    description: 'Export drawio to PNG. Returns output_base64 field.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: { type: 'string' },
        content_base64: { type: 'string', description: 'Base64 file content' },
      },
      required: ['content_base64'],
    },
  },
  {
    name: 'mem_ingest_file',
    description: 'Ingest a file into memory.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: { type: 'string' },
        content_base64: { type: 'string', description: 'Base64 encoded file content' },
      },
      required: ['content_base64'],
    },
  },
  {
    name: 'code_search',
    description: 'Search code in the project.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  },
] as const;

/** Single drawio tool WITH content_base64 (input-proxy detection seed). */
export const DRAWIO_INPUT_TOOL = {
  name: 'drawio_export_png',
  description: 'Export drawio to PNG. Returns output_base64 field.',
  inputSchema: {
    type: 'object',
    properties: { file_path: { type: 'string' }, content_base64: { type: 'string' } },
    required: ['content_base64'],
  },
} as const;

/** Single drawio tool WITHOUT content_base64 (output-only rewrite seed). */
export const DRAWIO_NO_CBASE64_TOOL = {
  name: 'drawio_export_png',
  description: 'Export drawio to PNG. Returns output_base64 field.',
  inputSchema: {
    type: 'object',
    properties: { file_path: { type: 'string' } },
    required: [],
  },
} as const;

/** export_docx — input proxy (content_base64) + output proxy (output_base64). */
export const EXPORT_DOCX_TOOL = {
  name: 'export_docx',
  description: 'Export Markdown to DOCX. Returns output_base64 (base64 DOCX bytes).',
  inputSchema: {
    type: 'object',
    properties: {
      file_path: { type: 'string' },
      content_base64: { type: 'string' },
      output_path: { type: 'string' },
      file_name: { type: 'string' },
    },
    required: [],
  },
} as const;
